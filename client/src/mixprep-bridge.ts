// MixPrep sandbox - the ONLY door from the /mixprep page (client/src/mixprep/**) into the site.
// The MixPrep page may import from the site only this file, "@/components/ui/*" and "@/lib/utils".
// scripts/mixprep-sandbox.mjs enforces it. See docs/features/mixprep.md.
import { useAuth } from "@/hooks/use-auth";

export { apiRequest, getAuthToken, queryClient } from "@/lib/queryClient";
export { useToast } from "@/hooks/use-toast";
export { SEO } from "@/components/SEO";
// The /flowline product-page look (owner, 2026-12-07: "/mixprep prelepa kao /flowline"):
// masked word reveals, fade-up blocks, hairlines, image wipes, parallax, section numbers.
// CSS is the "/flowline motion" block in index.css; the page root needs usePageMotion(ref).
export { Up, Words, useFlowlineMotion as usePageMotion, useParallax, useRelativeParallax } from "@/components/flowline/motion";
export { SectionIndex } from "@/components/home/HomeSections";

export type MixprepUser = { id: number; username: string; email: string; role: string };

/** The signed-in site user (only the fields MixPrep needs), or null. */
export function useMixprepUser(): { user: MixprepUser | null; isLoading: boolean } {
  const { user, isLoading } = useAuth();
  return {
    user: user ? { id: user.id, username: user.username, email: user.email, role: user.role } : null,
    isLoading,
  };
}

/** Where to send a signed-out visitor so they come back to /mixprep after signing in. */
export const SIGN_IN_PATH = "/prijava?next=/mixprep";
