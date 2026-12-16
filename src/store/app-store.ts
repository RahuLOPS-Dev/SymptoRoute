"use client"

import { create } from "zustand"
import { persist, createJSONStorage } from "zustand/middleware"
import type { View, UserProfile } from "@/lib/types"

type AppState = {
  // client-side view router (single / route)
  view: View
  selectedDoctorId: string | null
  selectedSpeciality: string | null

  // auth
  token: string | null
  user: UserProfile | null

  // navigation helpers
  go: (view: View) => void
  openDoctor: (doctorId: string) => void
  openSpeciality: (speciality: string) => void

  setAuth: (token: string, user: UserProfile) => void
  clearAuth: () => void
  setUser: (user: UserProfile) => void
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      view: "home",
      selectedDoctorId: null,
      selectedSpeciality: null,
      token: null,
      user: null,

      go: (view) => {
        set({ view })
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: "smooth" })
        }
      },
      openDoctor: (doctorId) => {
        set({ view: "appointment", selectedDoctorId: doctorId })
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: "smooth" })
        }
      },
      openSpeciality: (speciality) => {
        set({ view: "doctors", selectedSpeciality: speciality })
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: "smooth" })
        }
      },

      setAuth: (token, user) => set({ token, user }),
      clearAuth: () => set({ token: null, user: null, view: "home" }),
      setUser: (user) => set({ user }),
    }),
    {
      name: "prescripto-store",
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        view: s.view,
        selectedDoctorId: s.selectedDoctorId,
        selectedSpeciality: s.selectedSpeciality,
        token: s.token,
        user: s.user,
      }),
    }
  )
)
