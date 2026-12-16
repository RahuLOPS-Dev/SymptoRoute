import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { getCurrentUser } from "@/lib/auth"
import { slotAllowedForDoctor, isSlotStarted } from "@/lib/availability"
import { SLOT_TIMES, isValidSlotDate } from "@/lib/slot-times"
import { slidingWindowAllowed } from "@/lib/rate-limit"
import Razorpay from "razorpay"

// POST /api/payment/create-order — creates a Razorpay order for booking a slot
//
// v80 security fix: the order is PERSISTED in the PaymentOrder ledger bound
// to (userId, doctorId, slotDate, slotTime, amount). verify consumes that
// row exactly once, which closes order/slot/amount tampering and payment
// replay. Also: slotTime must be on the shared grid, slotDate within the
// booking horizon, and each user is capped at 10 orders / 10 minutes.
export async function POST(req: Request) {
  try {
    const user = await getCurrentUser(req)
    if (!user) return NextResponse.json({ success: false, message: "Please log in." }, { status: 401 })

    if (!slidingWindowAllowed(`payorder:${user.id}`, 10, 10 * 60 * 1000))
      return NextResponse.json(
        { success: false, message: "Too many payment attempts. Please wait a moment." },
        { status: 429 }
      )

    const body = await req.json().catch(() => null)
    const doctorId = String(body?.doctorId ?? "")
    const slotDate = String(body?.slotDate ?? "")
    const slotTime = String(body?.slotTime ?? "")

    if (!doctorId || !isValidSlotDate(slotDate) || !SLOT_TIMES.includes(slotTime))
      return NextResponse.json({ success: false, message: "Invalid slot." }, { status: 400 })

    const doctor = await db.doctor.findUnique({ where: { id: doctorId } })
    if (!doctor) return NextResponse.json({ success: false, message: "Doctor not found." }, { status: 404 })
    if (!doctor.approved || doctor.paused || !doctor.available)
      return NextResponse.json({ success: false, message: "Doctor not available." }, { status: 400 })
    if (isSlotStarted(slotDate, slotTime))
      return NextResponse.json({ success: false, message: "Slot has passed." }, { status: 400 })
    if (!slotAllowedForDoctor(doctor.workingHours, slotDate, slotTime))
      return NextResponse.json({ success: false, message: "Outside working hours." }, { status: 400 })

    // Check slot not already booked
    const slots = JSON.parse(doctor.slotsBooked || "{}")
    if (slots[slotDate]?.includes(slotTime))
      return NextResponse.json({ success: false, message: "Slot already booked." }, { status: 409 })

    const keyId = process.env.RAZORPAY_KEY_ID
    const keySecret = process.env.RAZORPAY_KEY_SECRET
    if (!keyId || !keySecret)
      return NextResponse.json({ success: false, message: "Payment not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET." }, { status: 500 })

    const rzp = new Razorpay({ key_id: keyId, key_secret: keySecret })
    const amount = doctor.fees * 100 // Razorpay uses paise

    const order = await rzp.orders.create({
      amount,
      currency: "INR",
      receipt: `symptoroute_${doctorId.slice(-8)}_${slotDate}`,
      notes: { doctorId, slotDate, slotTime, userId: user.id },
    })

    // v80: persist the order so verify can bind it to THIS booking.
    await db.paymentOrder.create({
      data: {
        orderId: order.id,
        userId: user.id,
        doctorId,
        slotDate,
        slotTime,
        amount,
        status: "open",
      },
    })

    return NextResponse.json({
      success: true,
      orderId: order.id,
      amount,
      currency: "INR",
      doctorName: doctor.name,
      keyId,
    })
  } catch (e) {
    console.error("[payment/create-order]", e)
    return NextResponse.json({ success: false, message: "Could not create the payment order." }, { status: 500 })
  }
}
