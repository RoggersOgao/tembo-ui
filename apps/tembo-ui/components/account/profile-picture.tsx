"use client"

import { useRef, useState } from "react"
import { Camera, Trash2 } from "lucide-react"
import { useAuth } from "@intellisirn/auth-next/client"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { toast } from "@workspace/ui/components/toast"
import {
  PICTURE_MAX_MB,
  PICTURE_TYPES,
  pictureProblem,
  useRemovePicture,
  useUploadPicture,
} from "@/hooks/use-account"
import { sayFailed } from "@/lib/fail"

/** The person's picture: shown beside their name in the menu. Sent straight to storage, never through this server. */
export function ProfilePicture() {
  const { user } = useAuth()
  const input = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const upload = useUploadPicture()
  const remove = useRemovePicture()
  if (!user) return null

  const name = user.name || user.email
  const busy = upload.isPending || remove.isPending

  const choose = (file: File | undefined) => {
    if (input.current) input.current.value = ""
    if (!file) return
    const problem = pictureProblem(file)
    if (problem) {
      toast.add({
        type: "error",
        title: "That picture cannot be used",
        description: problem,
      })
      return
    }
    setProgress(0)
    upload.mutate(
      { file, onProgress: setProgress },
      {
        onSuccess: () =>
          void toast.add({ type: "success", title: "Profile picture updated" }),
        onError: (err) => sayFailed("The picture was not saved", err),
        onSettled: () => setProgress(null),
      }
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Profile picture</CardTitle>
        <CardDescription>
          PNG, JPG, WebP or GIF, up to {PICTURE_MAX_MB} MB.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-4">
        <Avatar className="size-16 rounded-full">
          {user.image && <AvatarImage src={user.image} alt="" />}
          <AvatarFallback className="text-lg">
            {name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={input}
            type="file"
            accept={PICTURE_TYPES.join(",")}
            className="sr-only"
            aria-label="Choose a profile picture"
            tabIndex={-1}
            onChange={(e) => choose(e.target.files?.[0])}
          />
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <Camera aria-hidden="true" />
            {progress !== null
              ? `Sending… ${Math.round(progress * 100)}%`
              : user.image
                ? "Change"
                : "Add a picture"}
          </Button>
          {user.image && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Remove profile picture"
              disabled={busy}
              onClick={() =>
                remove.mutate(undefined, {
                  onSuccess: () =>
                    void toast.add({
                      type: "success",
                      title: "Profile picture removed",
                    }),
                  onError: (err) =>
                    sayFailed("The picture was not removed", err),
                })
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
