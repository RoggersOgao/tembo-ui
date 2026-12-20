// app/(site)/page.tsx
//
// The landing page, in the style of the Intellisirn landing page: a headline, the dashboard itself (small, working, with
// sample data), what Tembo does, how to start, and a closing call. The dashboard is at /dashboard.

import type { Metadata } from "next"
import Link from "next/link"
import { cacheLife } from "next/cache"

import {
  HeaderButtons,
  MainButtons,
} from "@/components/landing/account-buttons"
import { Features } from "@/components/landing/features"
import { Highlights } from "@/components/landing/highlights"
import { ProductDemo } from "@/components/landing/product-demo"
import { Steps } from "@/components/landing/steps"
import { Logo } from "@/components/layout/logo"
import { ThemeToggle } from "@/components/layout/theme-toggle"

export const metadata: Metadata = {
  title: "Tembo: file storage on your own servers",
  description:
    "Buckets, previews, share links, versions and backups on machines you run. Speaks S3, so any S3 client works with it.",
}

const WIDTH = "mx-auto w-full max-w-[88rem] px-5 sm:px-8"

export default function LandingPage() {
  return (
    <div className="landing min-h-dvh overflow-x-clip bg-background text-foreground selection:bg-primary/30">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-xl">
        <div className={`${WIDTH} flex h-14 items-center gap-3`}>
          <Link
            href="/"
            className="flex items-center gap-2 rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Logo />
            <span className="text-[15px] font-semibold tracking-tight">
              Tembo
            </span>
          </Link>
          <nav
            aria-label="On this page"
            className="ml-6 hidden gap-5 text-[13px] text-muted-foreground md:flex"
          >
            <a href="#features" className="hover:text-foreground">
              Features
            </a>
            <a href="#how" className="hover:text-foreground">
              How it works
            </a>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <ThemeToggle />
            <HeaderButtons />
          </div>
        </div>
      </header>

      <main>
        <section className={`${WIDTH} pt-16 pb-10 text-center sm:pt-24`}>
          <h1 className="mx-auto max-w-4xl text-[2rem] leading-tight font-bold tracking-[-0.03em] sm:text-[2.625rem]">
            File storage on your own servers.
            <span className="block text-muted-foreground">
              Simple enough for anyone in your team.
            </span>
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-muted-foreground">
            Buckets, previews, share links, versions and backups, in one
            dashboard. It speaks S3, so your code and tools work with it as they
            are.
          </p>
          <div className="mt-8">
            <MainButtons
              second={{ href: "#features", label: "See what it does" }}
            />
          </div>
        </section>

        <section
          aria-label="The dashboard, with sample files"
          className="mx-auto w-full max-w-[100rem] px-3 pt-6 sm:px-6"
        >
          <ProductDemo />
          <p className="mt-4 text-center text-xs text-muted-foreground lg:hidden">
            Sample files: nothing here is uploaded anywhere.
          </p>
        </section>

        <section
          id="features"
          className={`${WIDTH} scroll-mt-20 pt-28 lg:pt-16`}
        >
          <Title
            first="Everything a team keeps files in."
            second="And what keeps them safe."
          />
          <Features />
        </section>

        <section className={`${WIDTH} pt-24`}>
          <Highlights />
        </section>

        <section id="how" className={`${WIDTH} scroll-mt-20 pt-28`}>
          <Title
            first="Running in minutes."
            second="Then it is just storage."
          />
          <Steps />
        </section>

        <section className={`${WIDTH} py-28 text-center`}>
          <h2 className="text-[1.75rem] font-bold tracking-[-0.03em] sm:text-4xl">
            Keep your files where you can see them.
            <span className="block text-muted-foreground">
              Start with one bucket.
            </span>
          </h2>
          <div className="mt-8">
            <MainButtons second={{ href: "/signin", label: "Sign in" }} />
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div
          className={`${WIDTH} flex flex-wrap items-center justify-between gap-4 py-8 text-[13px] text-muted-foreground`}
        >
          <span className="flex items-center gap-2">
            <Logo className="h-5! w-7!" />
            Tembo
          </span>
          <span>
            © <CurrentYear /> Tembo
          </span>
        </div>
      </footer>
    </div>
  )
}

function Title({ first, second }: { first: string; second: string }) {
  return (
    <h2 className="mb-10 max-w-2xl text-[1.75rem] leading-tight font-bold tracking-[-0.03em] sm:text-4xl">
      {first}
      <span className="block text-muted-foreground">{second}</span>
    </h2>
  )
}

/** The year, worked out once a day rather than on every visit. */
async function CurrentYear() {
  "use cache"
  cacheLife("days")
  return new Date().getFullYear()
}
