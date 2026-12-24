"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Archive, Plus, Search } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@workspace/ui/components/command"
import { Kbd } from "@workspace/ui/components/kbd"
import { useBuckets } from "@/hooks/use-buckets"
import { usePermissions } from "@/hooks/use-account"
import { navFor, SETTINGS } from "./nav"

/** Ctrl K: go to a page or a bucket by typing its name. */
export function CommandMenu() {
  const router = useRouter()
  const { can } = usePermissions()
  const [open, setOpen] = useState(false)
  const { data: buckets = [] } = useBuckets()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "k" || !(e.metaKey || e.ctrlKey)) return
      e.preventDefault()
      setOpen((o) => !o)
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const go = (href: string) => {
    setOpen(false)
    router.push(href)
  }

  return (
    <>
      <Button
        variant="outline"
        aria-label="Search"
        className="text-muted-foreground max-sm:w-8 max-sm:px-0 sm:w-56 sm:justify-start"
        onClick={() => setOpen(true)}
      >
        <Search aria-hidden="true" />
        <span className="max-sm:hidden">Go to…</span>
        <Kbd className="ml-auto max-sm:hidden">Ctrl K</Kbd>
      </Button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Go to"
        description="Type the name of a bucket or a page"
      >
        <Command>
          <CommandInput placeholder="Type a bucket or a page…" />
          <CommandList>
            <CommandEmpty>Nothing with that name.</CommandEmpty>
            <CommandGroup heading="Pages">
              {[...navFor(can), SETTINGS].map(({ href, label, icon: Icon }) => (
                <CommandItem key={href} value={label} onSelect={() => go(href)}>
                  <Icon aria-hidden="true" /> {label}
                </CommandItem>
              ))}
              <CommandItem
                value="Create bucket"
                onSelect={() => go("/buckets?create=1")}
              >
                <Plus aria-hidden="true" /> Create bucket
              </CommandItem>
            </CommandGroup>
            {buckets.length > 0 && (
              <CommandGroup heading="Buckets">
                {buckets.map((b) => (
                  <CommandItem
                    key={b.id}
                    value={`bucket ${b.name}`}
                    onSelect={() => go(`/buckets/${b.id}`)}
                  >
                    <Archive aria-hidden="true" /> {b.name}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  )
}
