import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  type LucideIcon,
} from "lucide-react"

const KINDS: [LucideIcon, string][] = [
  [FileImage, "png jpg jpeg gif webp avif bmp svg ico heic tiff"],
  [FileVideo, "mp4 webm mov mkv avi ogv"],
  [FileAudio, "mp3 wav ogg flac m4a aac"],
  [FileArchive, "zip tar gz tgz rar 7z xz zst bz2"],
  [FileSpreadsheet, "csv xls xlsx ods tsv parquet"],
  [
    FileCode,
    "js ts tsx jsx json html css py rs go java c cpp sh sql xml yaml yml toml",
  ],
  [FileText, "txt md pdf doc docx odt rtf log"],
]

// The files the server can draw a picture of: what its thumbnailers (ffmpeg, pdftoppm, LibreOffice) read
const THUMBNAILED = new Set(
  (
    "jpg jpeg png gif webp bmp tif tiff avif qoi mp4 m4v mov mkv webm avi ts flv ogv wmv mpg mpeg 3gp pdf " +
    "doc docx odt rtf xls xlsx ods csv ppt pptx odp txt md json yaml yml toml xml html css js tsx jsx py rs go java c h cpp sh sql log ini"
  ).split(" ")
)

export function hasThumbnail(name: string): boolean {
  const ending = name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
  return THUMBNAILED.has(ending)
}

export function iconFor(name: string): LucideIcon {
  const ending = name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
  return (
    KINDS.find(
      ([, endings]) => ending && endings.split(" ").includes(ending)
    )?.[0] ?? File
  )
}

const OFFICE = new Set("doc docx odt rtf xls xlsx ods ppt pptx odp".split(" "))

/** A Word, Excel, PowerPoint or OpenDocument file: the server can make it into a PDF to read in the page. */
export function isOffice(name: string): boolean {
  const ending = name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
  return OFFICE.has(ending)
}

/** How a file can be shown in the page, by the type it was uploaded with. The API sends anything else as a download. */
export function previewOf(
  contentType: string
): "image" | "video" | "audio" | "pdf" | "text" | null {
  const type = contentType.split(";")[0]!.trim().toLowerCase()
  if (/^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon)$/.test(type)) return "image"
  if (/^video\/(mp4|webm|ogg)$/.test(type)) return "video"
  if (type.startsWith("audio/")) return "audio"
  if (type === "application/pdf") return "pdf"
  if (
    /^(text\/(?!html).+|application\/(json|xml|yaml|x-yaml|toml|javascript))$/.test(
      type
    )
  )
    return "text"
  return null
}
