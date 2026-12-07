// studioleflow.com/mixprep - owned by the MixPrep developer.
// Allowed imports: react, @tanstack/react-query, wouter, lucide-react, date-fns, zod, clsx,
// "@/components/ui/*", "@/lib/utils", "@/mixprep-bridge", and files inside client/src/mixprep.
//
// Placeholder until MixPrep launches: only the studio admin sees it, everyone else gets "not found".
import { useMixprepUser, SEO } from "@/mixprep-bridge";

export default function MixprepPage() {
  const { user, isLoading } = useMixprepUser();
  if (isLoading) return <div className="min-h-[60vh]" data-route-loading />;
  if (user?.role !== "admin") {
    return (
      <div className="container mx-auto px-4 py-24 text-center">
        <SEO title="Stranica nije pronađena - Studio LeFlow" description="" noIndex={true} />
        <h1 className="heading-lg">Stranica nije pronađena</h1>
      </div>
    );
  }
  return (
    <div className="container mx-auto max-w-3xl px-4 py-20">
      <SEO title="MixPrep - Studio LeFlow" description="MixPrep" noIndex={true} />
      <h1 className="heading-lg">MixPrep</h1>
      <p className="mt-3 text-muted-foreground">U pripremi. Ovu stranicu za sada vidi samo admin.</p>
    </div>
  );
}
