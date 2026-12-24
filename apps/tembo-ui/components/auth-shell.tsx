import type { ReactNode } from "react"

// Every signed-out page: one card in the middle of the screen, with links under it. A project with its own
// branding (set in the configurator) brings its own card, so this one steps aside. It also stays away while
// the form loads: just a spinner on the page, not a card that changes once the branding arrives.
export function AuthShell({
  children,
  footer,
}: {
  children: ReactNode
  footer?: ReactNode
}) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="group/shell w-full max-w-[400px]">
        <div className="rounded-xl border border-border bg-card p-6 shadow-sm has-[[data-auth-branding],[role=status][aria-busy=true]]:border-0 has-[[data-auth-branding],[role=status][aria-busy=true]]:bg-transparent has-[[data-auth-branding],[role=status][aria-busy=true]]:p-0 has-[[data-auth-branding],[role=status][aria-busy=true]]:shadow-none sm:p-8">
          {children}
        </div>
        {footer && (
          <div className="mt-6 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground group-has-[[role=status][aria-busy=true]]/shell:hidden [&_a]:font-medium [&_a]:text-foreground [&_a]:hover:underline">
            {footer}
          </div>
        )}
      </div>
    </main>
  )
}
