import type { Metadata } from "next"
import { StudyWorkspace } from "@/components/study-workspace"

export const metadata: Metadata = {
  title: "Study | Polaris AI",
  description: "Ask questions about your PDF and trace grounded answers to their source passages.",
}

type StudyPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function StudyPage({ searchParams }: StudyPageProps) {
  const params = await searchParams
  const questionValue = params.question
  const initialQuestion = Array.isArray(questionValue)
    ? questionValue[0] ?? ""
    : questionValue ?? ""
  const uploadValue = params.upload
  const initialUpload = Array.isArray(uploadValue)
    ? uploadValue[0] === "1"
    : uploadValue === "1"

  return (
    <StudyWorkspace
      initialQuestion={initialQuestion.slice(0, 2000)}
      initialUpload={initialUpload}
    />
  )
}
