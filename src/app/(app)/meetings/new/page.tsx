import { requireUser } from "@/lib/auth";
import { PageHeader, Section } from "@/components/ui";
import { assignOptions } from "@/lib/meetings";
import { SharedFiles } from "./shared";

export default async function NewMeetingPage() {
  await requireUser("leads");
  const options = await assignOptions();
  const direct = !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
  return (
    <>
      <PageHeader title="New meeting" back={{ href: "/meetings", label: "Meetings" }} subtitle="Shared from your phone. Pick the client if you know it, then upload." />
      <Section title="Recordings">
        <SharedFiles options={options} direct={direct} />
      </Section>
    </>
  );
}
