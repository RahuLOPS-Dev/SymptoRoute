import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import { slotAllowedForDoctor, isSlotStarted } from "@/lib/availability"
import { SLOT_TIMES, isValidSlotDate } from "@/lib/slot-times"
import crypto from "crypto"

// POST /api/payment/verify — verifies Razorpay signature + creates the appointment
//
// v80 security fixes:
//  1. ORDER BINDING — the signature alone only proved "some real payment
//     happened". Now the (order, user, doctor, slot, amount) tuple must match
//     the PaymentOrder row create-order persisted, so paying for the cheapest
//     doctor no longer books any other doctor/slot as "paid".
//  2. REPLAY / CROSS-USER REUSE — a payment id can back exactly ONE
//     appointment: the order row is consumed atomically and the
//     razorpayPaymentId must be unseen.
//  3. RACE — slot check + write + order consume + appointment create run in
//     one interactive transaction with a re-read, so two concurrent verifies
//     cannot both pass the slot-free check.
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user) return NextResponse.json({ success: false, message: "Please log in." }, { status: 401 })

    const body = await req.json().catch(() => null)
    const { razorpay_payment_id, razorpay_order_id, razorpay_signature, doctorId, slotDate, slotTime } = body || {}

    if (!razorpay_payment_id || !razorpay_order_id || !razorpay_signature || !doctorId || !slotDate || !slotTime)
      return NextResponse.json({ success: false, message: "Missing payment details." }, { status: 400 })

    if (!isValidSlotDate(slotDate) || !SLOT_TIMES.includes(String(slotTime)))
      return NextResponse.json({ success: false, message: "Invalid slot." }, { status: 400 })

    // Verify signature
    const keySecret = process.env.RAZORPAY_KEY_SECRET
    if (!keySecret) return NextResponse.json({ success: false, message: "Payment not configured." }, { status: 500 })

    const expectedSig = crypto.createHmac("sha256", keySecret).update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex")
    if (expectedSig !== razorpay_signature)
      return NextResponse.json({ success: false, message: "Payment verification failed." }, { status: 400 })

    // ── v80: order binding — the order must be one THIS user created, for
    // THIS doctor/slot, at the doctor's CURRENT fee, and still open.
    const order = await db.paymentOrder.findUnique({ where: { orderId: String(razorpay_order_id) } })
    if (
      !order ||
      order.status !== "open" ||
      order.userId !== user.id ||
      order.doctorId !== doctorId ||
      order.slotDate !== slotDate ||
      order.slotTime !== slotTime
    ) {
      return NextResponse.json({ success: false, message: "This payment does not match the booking." }, { status: 400 })
    }

    // v80: replay dedup — a payment id backs exactly one appointment.
    const seenPayment = await db.appointment.findFirst({
      where: { razorpayPaymentId: String(razorpay_payment_id) },
      select: { id: true },
    })
    if (seenPayment)
      return NextResponse.json({ success: false, message: "This payment was already used." }, { status: 409 })

    const doctor = await db.doctor.findUnique({ where: { id: doctorId } })
    if (!doctor) return NextResponse.json({ success: false, message: "Doctor not found." }, { status: 404 })
    if (!doctor.approved || doctor.paused)
      return NextResponse.json({ success: false, message: "Doctor not available." }, { status: 400 })
    if (isSlotStarted(slotDate, slotTime))
      return NextResponse.json({ success: false, message: "Slot has passed." }, { status: 400 })
    if (!slotAllowedForDoctor(doctor.workingHours, slotDate, slotTime))
      return NextResponse.json({ success: false, message: "Outside working hours." }, { status: 400 })
    if (order.amount !== doctor.fees * 100)
      return NextResponse.json({ success: false, message: "The fee changed since checkout. Please start again." }, { status: 409 })

    // ── v80: atomic slot-book + order-consume + appointment-create ──
    const appointmentId = await db.$transaction(async (tx) => {
      const fresh = await tx.doctor.findUnique({ where: { id: doctor.id } })
      if (!fresh) throw new Error("DOCTOR_GONE")
      const slots = JSON.parse(fresh.slotsBooked || "{}")
      if (slots[slotDate]?.includes(slotTime)) throw new Error("SLOT_TAKEN")

      // Consume the order exactly once: the conditional update makes a
      // concurrent replay of the same order fail with count === 0.
      const consumed = await tx.paymentOrder.updateMany({
        where: { orderId: order.orderId, status: "open" },
        data: { status: "consumed" },
      })
      if (consumed.count === 0) throw new Error("ORDER_USED")

      slots[slotDate] = [...(slots[slotDate] || []), slotTime]
      await tx.doctor.update({ where: { id: doctor.id }, data: { slotsBooked: JSON.stringify(slots) } })

      const appointment = await tx.appointment.create({
        data: {
          userId: user.id, doctorId: doctor.id, slotDate, slotTime, amount: doctor.fees,
          cancelled: false, isCompleted: false, paymentStatus: "paid",
          razorpayPaymentId: String(razorpay_payment_id), razorpayOrderId: order.orderId,
          userName: user.name, userEmail: user.email,
          doctorName: doctor.name, doctorSpeciality: doctor.speciality,
          doctorImage: doctor.image, doctorDegree: doctor.degree, doctorFees: doctor.fees,
          doctorAddress1: doctor.address1, doctorAddress2: doctor.address2,
        },
      })
      return appointment.id
    })

    return NextResponse.json({ success: true, message: "Payment verified & appointment booked!", appointmentId })
  } catch (e: unknown) {
    const code = e instanceof Error ? e.message : ""
    if (code === "SLOT_TAKEN")
      return NextResponse.json({ success: false, message: "That slot was just taken. Please pick another time." }, { status: 409 })
    if (code === "ORDER_USED")
      return NextResponse.json({ success: false, message: "This payment was already used." }, { status: 409 })
    if (code === "DOCTOR_GONE")
      return NextResponse.json({ success: false, message: "Doctor not found." }, { status: 404 })
    console.error("[payment/verify]", e)
    return NextResponse.json({ success: false, message: "Verification failed." }, { status: 500 })
  }
}
