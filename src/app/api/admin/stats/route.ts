import { NextResponse } from "next/server"
import { db } from "@/lib/db"
import { requireAdmin } from "@/lib/auth"
import { doctorStatus } from "@/lib/availability"

/**
 * GET /api/admin/stats  — dashboard overview for the admin panel.
 * Returns totals, speciality distribution, and the 8 most recent bookings.
 *
 * Auth: requires an admin session token (role === "admin"). 403 otherwise.
 */
export async function GET(req: Request) {
  try {
    const admin = await requireAdmin(req)
    if (!admin)
      return NextResponse.json(
        { success: false, message: "Admin access required." },
        { status: 403 }
      )

    const [doctors, patients, recentRows, totalCount, todayCount, revenueRows] =
      await Promise.all([
        db.doctor.findMany({
          select: {
            id: true,
            speciality: true,
            available: true,
            approved: true,
            paused: true,
            workingHours: true,
          },
        }),
        db.user.count(),
        db.appointment.findMany({
          orderBy: { createdAt: "desc" },
          take: 8,
          select: {
            id: true,
            userName: true,
            userEmail: true,
            doctorName: true,
            doctorSpeciality: true,
            slotDate: true,
            slotTime: true,
            amount: true,
            cancelled: true,
            isCompleted: true,
            createdAt: true,
          },
        }),
        db.appointment.count(),
        // "today" matches the slotDate format (d_m_yyyy) using IST.
        db.appointment.count({
          where: {
            slotDate: `${new Date(Date.now() + (5 * 60 + 30) * 60 * 1000)
              .getUTCDate()}_${new Date(Date.now() + (5 * 60 + 30) * 60 * 1000)
              .getUTCMonth() + 1}_${new Date(Date.now() + (5 * 60 + 30) * 60 * 1000)
              .getUTCFullYear()}`,
          },
        }),
        db.appointment.aggregate({
          where: { cancelled: false },
          _sum: { amount: true },
        }),
      ])

    const revenue = revenueRows._sum.amount ?? 0

    // Active = currently open (doctorStatus.available === true) AND approved.
    const active = doctors.filter(
      (d) =>
        doctorStatus(d.workingHours, d.available, d.paused, d.approved).available
    ).length

    // Speciality distribution — count doctors per speciality.
    const specialityMap = new Map<string, number>()
    for (const d of doctors) {
      specialityMap.set(d.speciality, (specialityMap.get(d.speciality) ?? 0) + 1)
    }
    const specialities = Array.from(specialityMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)

    const recent = recentRows.map((a) => ({
      id: a.id,
      userName: a.userName,
      userEmail: a.userEmail,
      doctorName: a.doctorName,
      doctorSpeciality: a.doctorSpeciality,
      slotDate: a.slotDate,
      slotTime: a.slotTime,
      amount: a.amount,
      cancelled: a.cancelled,
      isCompleted: a.isCompleted,
      createdAt: a.createdAt.toISOString(),
    }))

    return NextResponse.json({
      success: true,
      stats: {
        totals: {
          doctors: doctors.length,
          patients,
          appointments: totalCount,
          today: todayCount,
          active,
          revenue,
        },
        specialities,
        recent,
      },
    })
  } catch (e) {
    console.error("[route] src/app/api/admin/stats/route.ts", e)
    return NextResponse.json(
      { success: false, message: "Could not load admin stats." },
      { status: 500 }
    )
  }
}
