import { toast } from "@workspace/ui/components/toast"

/** Says that something the person asked for did not happen, and why. */
export function sayFailed(title: string, error: unknown) {
  toast.add({
    type: "error",
    title,
    description: error instanceof Error ? error.message : "Please try again.",
  })
}
