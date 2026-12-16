"use client"

import * as React from "react"
import { motion, AnimatePresence } from "framer-motion"
import {
  Menu, X, Stethoscope, ShieldCheck, LogOut, User, CalendarDays, Activity, ChevronDown,
} from "lucide-react"
import { useAppStore } from "@/store/app-store"
import { api } from "@/lib/api"
import { ThemeToggle } from "@/components/theme/theme-toggle"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger,
} from "@/components/ui/sheet"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { cn } from "@/lib/utils"
import type { View } from "@/lib/types"

const NAV_ITEMS: { label: string; view: View; icon: React.ReactNode }[] = [
  { label: "Home", view: "home", icon: <Stethoscope className="h-4 w-4" /> },
  { label: "All Doctors", view: "doctors", icon: <User className="h-4 w-4" /> },
  { label: "About", view: "about", icon: <Activity className="h-4 w-4" /> },
  { label: "AI Symptom Check", view: "symptom-checker", icon: <Activity className="h-4 w-4" /> },
]

export function Navbar() {
  const { view, go, user, token, clearAuth } = useAppStore()
  const [mobileOpen, setMobileOpen] = React.useState(false)
  const [apptCount, setApptCount] = React.useState<number>(0)

  // Fetch the user's appointment count for the "My Appointments" badge.
  // Only runs when logged in; silent on error.
  React.useEffect(() => {
    if (!token) {
      setApptCount(0)
      return
    }
    let active = true
    api
      .listAppointments()
      .then((list) => {
        if (!active) return
        // Only count non-cancelled appointments.
        setApptCount(list.filter((a) => !a.cancelled).length)
      })
      .catch(() => {
        if (active) setApptCount(0)
      })
    return () => {
      active = false
    }
  }, [token, view])

  const handleNav = (v: View) => {
    if (!mobileOpen) {
      go(v)
      return
    }
    // Mobile-sheet navigation: close the sheet FIRST and defer go(). The
    // radix Sheet holds a body scroll-lock while open; when it unmounts
    // (~300ms exit animation) it RESTORES the pre-open scroll position,
    // which cancels go()'s smooth scroll-to-top and left the destination
    // view's header clipped under the sticky navbar on phones (live-audit
    // "icon cut off" bug). Navigating after the sheet is gone lets the
    // scroll-to-top win. Desktop nav never passes through this branch.
    setMobileOpen(false)
    window.setTimeout(() => go(v), 350)
  }

  const logout = () => {
    clearAuth()
    go("home")
  }

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Brand — mark + visible HTML wordmark so "SymptoRoute" always shows */}
        <button onClick={() => handleNav("home")} className="group flex items-center gap-2.5" aria-label="SymptoRoute home">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-sky-700 shadow-sm transition-transform group-hover:scale-105">
            <svg viewBox="0 0 48 48" className="h-5 w-5" fill="none" aria-hidden="true">
              <path d="M9 30 C 15 30, 15 18, 21 18 C 27 18, 27 30, 33 30 L 37 30" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" fill="none"/>
              <circle cx="37" cy="30" r="3.2" fill="#ffffff"/>
            </svg>
          </span>
          <span className="text-lg font-extrabold tracking-tight text-foreground">
            Sympto<span className="text-wave">Route</span>
          </span>
        </button>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-1 md:flex">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.view}
              onClick={() => handleNav(item.view)}
              className={cn(
                "relative rounded-lg px-3.5 py-2 text-sm font-medium transition-colors",
                view === item.view
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {item.label}
              {view === item.view && (
                <motion.span
                  layoutId="nav-active"
                  className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary"
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                />
              )}
            </button>
          ))}
        </nav>

        {/* Right cluster */}
        <div className="flex items-center gap-1.5">
          <ThemeToggle />

          {/* Admin button — only visible to admins */}
          {token && user?.role === "admin" && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => go("admin-panel")}
              className="hidden gap-2 sm:inline-flex"
              aria-label="Open admin panel"
            >
              <ShieldCheck className="h-4 w-4" /> Admin
            </Button>
          )}

          {/* Doctor button — visible to everyone */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => go("doctor-panel")}
            className="hidden gap-2 sm:inline-flex"
            aria-label="Open doctor panel"
          >
            <Stethoscope className="h-4 w-4" /> Doctor
          </Button>

          {token && user ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="ml-1 flex items-center gap-1.5 rounded-full border border-border bg-card pl-1 pr-2.5 py-1 transition-colors hover:bg-accent">
                  <Avatar className="h-7 w-7">
                    {user.image ? (
                      <AvatarImage src={user.image} alt={`${user.name}'s profile photo`} />
                    ) : null}
                    <AvatarFallback className="bg-primary text-primary-foreground text-xs font-semibold">
                      {user.name?.[0]?.toUpperCase() || "A"}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden text-sm font-medium text-foreground sm:inline">{user.name?.split(" ")[0]}</span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="flex flex-col gap-0.5">
                  <span className="font-semibold text-foreground">{user.name}</span>
                  <span className="text-xs font-normal text-muted-foreground">{user.email}</span>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => go("my-profile")} className="cursor-pointer">
                  <User className="mr-2 h-4 w-4" /> My Profile
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => go("my-appointments")} className="cursor-pointer">
                  <CalendarDays className="mr-2 h-4 w-4" />
                  <span className="flex items-center gap-2">
                    My Appointments
                    {apptCount > 0 && (
                      <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                        {apptCount}
                      </span>
                    )}
                  </span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={logout} className="cursor-pointer text-destructive focus:text-destructive">
                  <LogOut className="mr-2 h-4 w-4" /> Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button size="sm" onClick={() => go("login")} className="hidden sm:inline-flex">
              Create account
            </Button>
          )}

          {/* Mobile menu trigger */}
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="md:hidden" aria-label="Open menu">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-[300px] sm:w-[340px]">
              <SheetHeader className="pb-4">
                <SheetTitle className="flex items-center gap-2 text-left">
                  <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-sky-500 to-sky-700">
                    <svg viewBox="0 0 48 48" className="h-4 w-4" fill="none" aria-hidden="true">
                      <path d="M9 30 C 15 30, 15 18, 21 18 C 27 18, 27 30, 33 30 L 37 30" stroke="#ffffff" strokeWidth="3" strokeLinecap="round" fill="none"/>
                      <circle cx="37" cy="30" r="3.2" fill="#ffffff"/>
                    </svg>
                  </span>
                  <span className="text-base font-extrabold tracking-tight">
                    Sympto<span className="text-wave">Route</span>
                  </span>
                </SheetTitle>
              </SheetHeader>
              <div className="flex flex-col gap-1">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.view}
                    onClick={() => handleNav(item.view)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                      view === item.view
                        ? "bg-primary/10 text-primary"
                        : "text-muted-foreground hover:bg-accent hover:text-foreground"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="mt-4 flex flex-col gap-1 border-t border-border pt-4">
                <Button variant="outline" className="justify-start" onClick={() => handleNav("doctor-panel")}>
                  <Stethoscope className="mr-2 h-4 w-4" /> Doctor Panel
                </Button>
                {token && user?.role === "admin" && (
                  <Button variant="outline" className="justify-start" onClick={() => handleNav("admin-panel")}>
                    <ShieldCheck className="mr-2 h-4 w-4" /> Admin Panel
                  </Button>
                )}
              </div>
              <div className="mt-6 border-t border-border pt-4">
                {token && user ? (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-3 px-3 pb-3">
                      <Avatar className="h-10 w-10">
                        {user.image ? (
                          <AvatarImage src={user.image} alt={`${user.name}'s profile photo`} />
                        ) : null}
                        <AvatarFallback className="bg-primary text-sm font-semibold text-primary-foreground">
                          {user.name?.[0]?.toUpperCase() || "A"}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
                        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                      </div>
                    </div>
                    <Button variant="outline" className="justify-start" onClick={() => handleNav("my-profile")}>
                      <User className="mr-2 h-4 w-4" /> My Profile
                    </Button>
                    <Button variant="outline" className="justify-start" onClick={() => handleNav("my-appointments")}>
                      <CalendarDays className="mr-2 h-4 w-4" />
                      <span className="flex items-center gap-2">
                        My Appointments
                        {apptCount > 0 && (
                          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                            {apptCount}
                          </span>
                        )}
                      </span>
                    </Button>
                    <Button variant="outline" className="justify-start text-destructive" onClick={logout}>
                      <LogOut className="mr-2 h-4 w-4" /> Logout
                    </Button>
                  </div>
                ) : (
                  <Button className="w-full" onClick={() => handleNav("login")}>
                    Create account / Log in
                  </Button>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  )
}
