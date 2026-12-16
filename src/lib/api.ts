"use client"

import { useAppStore } from "@/store/app-store"
import type {
  Appointment,
  ChatMessage,
  PublicDoctor,
  SymptomAnalysis,
  UserProfile,
} from "@/lib/types"

async function request<T>(path: string, init?: RequestInit & { token?: string }): Promise<T> {
  const token = init?.token ?? useAppStore.getState().token
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(init?.headers as Record<string, string>) }
  if (token) headers["token"] = token
  const res = await fetch(path, { ...init, headers })
  const data = await res.json().catch(() => ({ success: false, message: "Server returned an invalid response." }))
  if (!res.ok && !data.success) {
    throw new Error(data.message || `Request failed (${res.status})`)
  }
  if (data.success === false) {
    throw new Error(data.message || "Request failed.")
  }
  return data as T
}

type ApiResponse<T> = { success: true; message?: string } & T

export const api = {
  async listDoctors(): Promise<PublicDoctor[]> {
    const r = await request<{ doctors: PublicDoctor[] }>("/api/doctors")
    return r.doctors
  },

  async getDoctor(id: string): Promise<PublicDoctor> {
    const r = await request<{ doctor: PublicDoctor }>(`/api/doctors/${id}`)
    return r.doctor
  },

  // Multi-step signup (about-you → credentials → code): this is the FINAL
  // step's call. The account is only created (and the session issued) after
  // the emailed code is confirmed by registerVerify.
  async register(
    name: string,
    email: string,
    password: string,
    age?: string,
    gender?: string
  ): Promise<{ requiresOtp: boolean; message: string }> {
    return request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({ name, email, password, age, gender }),
    })
  },

  // Signup step 2 — enter the emailed code; the account is only created
  // (and the session issued) after the code is confirmed.
  async registerVerify(email: string, code: string): Promise<ApiResponse<{ token: string; user: UserProfile; created: boolean }>> {
    return request("/api/auth/register/verify", { method: "POST", body: JSON.stringify({ email, code }) })
  },

  // Password login step 1 — verifies the password, then emails a code.
  // Patients NEVER get a token from this call (admins do; they are the
  // password-only trust root). Step 2 is loginVerify.
  async login(email: string, password: string): Promise<{ requiresOtp?: boolean; message?: string; token?: string; user?: UserProfile }> {
    return request("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) })
  },

  // Password login step 2 — confirm the emailed code, receive the session.
  async loginVerify(email: string, code: string): Promise<ApiResponse<{ token: string; user: UserProfile }>> {
    return request("/api/auth/login/verify", { method: "POST", body: JSON.stringify({ email, code }) })
  },

  // Forgot password — emails a reset code to the account's address.
  async passwordForgot(email: string): Promise<{ message: string }> {
    const r = await request<{ message: string }>("/api/auth/password/forgot", {
      method: "POST",
      body: JSON.stringify({ email }),
    })
    return { message: r.message ?? "Reset code requested." }
  },

  // Reset step 2 — code + new password verified atomically; signs the user
  // in on success.
  async passwordReset(email: string, code: string, newPassword: string): Promise<ApiResponse<{ token: string; user: UserProfile }>> {
    return request("/api/auth/password/reset", {
      method: "POST",
      body: JSON.stringify({ email, code, newPassword }),
    })
  },

  // Google sign-in step 1 — emails a verification code to the Google
  // address chosen in the Google dialog.
  async googleStart(email: string): Promise<{ message: string }> {
    const r = await request<{ message: string }>("/api/auth/google/start", {
      method: "POST",
      body: JSON.stringify({ email }),
    })
    return { message: r.message ?? "Code requested." }
  },

  // Google Identity Services — public config probe. Client IDs are public
  // by design (embedded in every Google-enabled page's HTML); the actual
  // security check happens server-side. Never throws: a failed probe just
  // means the manual Google-email dialog stays in place.
  async googleConfig(): Promise<{ configured: boolean; clientId: string | null }> {
    try {
      const r = await request<{ configured?: boolean; clientId?: string | null }>(
        "/api/auth/google/config"
      )
      return { configured: Boolean(r.configured), clientId: r.clientId ?? null }
    } catch {
      return { configured: false, clientId: null }
    }
  },

  // REAL Google sign-in step 1 — the browser's Google button (account
  // picker) returns a signed ID token; the backend verifies it against
  // Google's keys and emails the code. Resending within Google's token
  // lifetime keeps the verified name/photo riding along.
  async googleCredential(credential: string): Promise<{ email: string; message: string }> {
    const r = await request<{ email: string; message?: string }>("/api/auth/google", {
      method: "POST",
      body: JSON.stringify({ credential }),
    })
    return { email: r.email, message: r.message ?? "Code sent." }
  },

  // Google sign-in step 2 — confirm the code, receive the session (first
  // success creates the account).
  async googleVerify(email: string, code: string): Promise<ApiResponse<{ token: string; user: UserProfile; created: boolean }>> {
    return request("/api/auth/google/verify", { method: "POST", body: JSON.stringify({ email, code }) })
  },

  // Passwordless login: request a 6-digit code — delivered by EMAIL only
  // (admin-panel SMTP > env SMTP > Resend > direct-MX; see src/lib/mailer.ts).
  // The code is never part of any API response. 503 = delivery failed.
  async otpRequest(email: string, name?: string): Promise<{ message: string }> {
    const r = await request<{ message: string }>("/api/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ email, name }),
    })
    return { message: r.message ?? "Code requested." }
  },

  async otpVerify(
    email: string,
    code: string
  ): Promise<ApiResponse<{ token: string; user: UserProfile; created: boolean }>> {
    return request("/api/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ email, code }),
    })
  },

  async getProfile(): Promise<ApiResponse<{ user: UserProfile }>> {
    return request("/api/auth/profile")
  },

  async updateProfile(payload: Partial<UserProfile>): Promise<ApiResponse<{ user: UserProfile }>> {
    return request("/api/auth/profile", { method: "POST", body: JSON.stringify(payload) })
  },

  async listAppointments(): Promise<Appointment[]> {
    const r = await request<{ appointments: Appointment[] }>("/api/appointments")
    return r.appointments
  },

  // v80: bookAppointment removed — booking must go through the payment flow
  // (create-order → checkout → /api/payment/verify), which is the only path
  // that creates appointments now.

  async cancelAppointment(appointmentId: string): Promise<ApiResponse<Record<string, never>>> {
    return request("/api/appointments/cancel", { method: "POST", body: JSON.stringify({ appointmentId }) })
  },

  // v68: `history` carries the user's earlier messages from this chat so the
  // server can merge context when a follow-up alone extracts nothing (e.g.
  // "I have had this since 6 days" after a symptom description).
  async analyzeSymptoms(symptomsText: string, history: string[] = []): Promise<SymptomAnalysis> {
    const r = await request<{ data: SymptomAnalysis }>("/api/symptom/analyze", {
      method: "POST",
      body: JSON.stringify({ symptomsText, history }),
    })
    return r.data
  },

  // Patient feedback on a triage result — the weak signal of the
  // learning-from-corrections loop. Lands in the review queue; only a
  // doctor/admin approval ever influences routing.
  async submitSymptomFeedback(payload: {
    symptomsText: string
    symptoms: string[]
    predictedDisease: string | null
    predictedSpeciality: string
    correctedSpeciality?: string
    correctedDisease?: string
    note?: string
  }): Promise<{ message: string }> {
    const r = await request<{ message: string }>("/api/symptom/feedback", {
      method: "POST",
      body: JSON.stringify(payload),
    })
    return { message: r.message ?? "Feedback submitted." }
  },

  async listChatMessages(): Promise<ChatMessage[]> {
    const r = await request<{ messages: ChatMessage[] }>("/api/chat/messages")
    return r.messages
  },

  async saveChatMessage(msg: { role: "user" | "ai"; text?: string; analysis?: SymptomAnalysis }): Promise<{ id: string }> {
    const r = await request<{ id: string }>("/api/chat/messages", {
      method: "POST",
      body: JSON.stringify(msg),
    })
    return { id: r.id }
  },

  async clearChat(): Promise<void> {
    await request("/api/chat/clear", { method: "DELETE" })
  },
}
