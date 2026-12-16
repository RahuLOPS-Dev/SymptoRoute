"use client"

import { useEffect } from "react"
import { AnimatePresence, motion } from "framer-motion"
import { useAppStore } from "@/store/app-store"
import { Navbar } from "@/components/prescripto/navbar"
import { Footer } from "@/components/prescripto/footer"
import { HomeView } from "@/components/prescripto/views/home-view"
import { DoctorsView } from "@/components/prescripto/views/doctors-view"
import { AboutView } from "@/components/prescripto/views/about-view"
import { ContactView } from "@/components/prescripto/views/contact-view"
import { LoginView } from "@/components/prescripto/views/login-view"
import { AppointmentView } from "@/components/prescripto/views/appointment-view"
import { MyAppointmentsView } from "@/components/prescripto/views/my-appointments-view"
import { MyProfileView } from "@/components/prescripto/views/my-profile-view"
import { SymptomCheckerView } from "@/components/prescripto/views/symptom-checker-view"
import { AdminPanelView } from "@/components/prescripto/views/admin-panel-view"
import { DoctorPanelView } from "@/components/prescripto/views/doctor-panel-view"

export default function Page() {
  const view = useAppStore((s) => s.view)

  // Keep the document title in sync with the active view
  useEffect(() => {
    const titles: Record<string, string> = {
      home: "SymptoRoute — AI-Powered Doctor Appointments",
      doctors: "All Doctors — SymptoRoute",
      about: "About — SymptoRoute",
      contact: "Contact — SymptoRoute",
      login: "Login — SymptoRoute",
      "my-profile": "My Profile — SymptoRoute",
      "my-appointments": "My Appointments — SymptoRoute",
      appointment: "Book Appointment — SymptoRoute",
      "symptom-checker": "AI Symptom Checker — SymptoRoute",
      "admin-panel": "Admin Panel — SymptoRoute",
      "doctor-panel": "Doctor Panel — SymptoRoute",
    }
    if (typeof document !== "undefined") document.title = titles[view] ?? titles.home
  }, [view])

  // Admin + doctor panels render full-bleed (their own header/footer).
  if (view === "admin-panel") {
    return (
      <div className="min-h-screen bg-background">
        <AdminPanelView />
      </div>
    )
  }
  if (view === "doctor-panel") {
    return (
      <div className="min-h-screen bg-background">
        <DoctorPanelView />
      </div>
    )
  }

  // The login view renders full-bleed — its own immersive split-screen
  // layout with a "back to home" control, so no navbar/footer around it.
  if (view === "login") {
    return (
      <div className="min-h-screen bg-background">
        <LoginView />
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1">
        <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={view}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25, ease: "easeOut" }}
              className="py-8 sm:py-10"
            >
              {view === "home" && <HomeView />}
              {view === "doctors" && <DoctorsView />}
              {view === "about" && <AboutView />}
              {view === "contact" && <ContactView />}
              {view === "login" && <LoginView />}
              {view === "appointment" && <AppointmentView />}
              {view === "my-appointments" && <MyAppointmentsView />}
              {view === "my-profile" && <MyProfileView />}
              {view === "symptom-checker" && <SymptomCheckerView />}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
      <Footer />
    </div>
  )
}
