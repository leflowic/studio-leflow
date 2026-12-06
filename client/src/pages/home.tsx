import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { Music, ArrowRight, Play, AlertCircle, Gamepad2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { motion } from "framer-motion";
import { FadeInWhenVisible } from "@/components/motion/FadeIn";
import { EditableText } from "@/components/cms/EditableText";
import { SEO } from "@/components/SEO";
import { HeroSpectrum } from "@/components/home/HeroSpectrum";
import { AboutStudio, ServiceOffers, ClientVoices, HomeFaq, ClosingCta, CTA_GLOW } from "@/components/home/HomeSections";
import { BeforeAfterSection } from "@/components/home/BeforeAfterPlayer";
import { ProcessSection } from "@/components/home/ProcessSection";
import { ForYouToday } from "@/components/home/ForYouToday";
import leflowLogo from "@/assets/leflow-logo.png";
import { PlatformMarquee } from "@/components/home/PlatformMarquee";

import type { CmsContent } from "@shared/schema";

function GameAnnouncement() {
  const { data } = useQuery<any>({
    queryKey: ["/api/game/upcoming"],
    refetchInterval: 60000,
    staleTime: 30000,
  });

  const [countdown, setCountdown] = useState("");

  useEffect(() => {
    if (!data?.isToday || data?.isOpen) return;
    const tick = () => {
      const belgrade = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }));
      const belgHour = belgrade.getHours();
      const belgMin = belgrade.getMinutes();
      const belgSec = belgrade.getSeconds();
      const nowSecs = belgHour * 3600 + belgMin * 60 + belgSec;
      const openSecs = data.openHour * 3600 + data.openMinute * 60;
      const left = openSecs - nowSecs;
      if (left <= 0) { setCountdown(""); return; }
      const h = Math.floor(left / 3600);
      const m = Math.floor((left % 3600) / 60);
      const s = left % 60;
      setCountdown(h > 0
        ? `${h}h ${String(m).padStart(2,'0')}min`
        : `${m}:${String(s).padStart(2,'0')}`
      );
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [data]);

  // Hide unless the server actually returned a scheduled game (no challenge = {} / null).
  if (!data?.challengeDate || data.openHour == null || data.openMinute == null) return null;

  const openTime = `${String(data.openHour).padStart(2,'0')}:${String(data.openMinute).padStart(2,'0')}`;

  if (data.isOpen) return null; // dugme već pokazuje LIVE

  const dateLabel = (() => {
    if (data.isToday) return `danas u ${openTime}`;
    const d = new Date(data.challengeDate + "T12:00:00Z");
    const days = ["u nedelju", "u ponedeljak", "u utorak", "u sredu", "u četvrtak", "u petak", "u subotu"];
    const months = ["januara", "februara", "marta", "aprila", "maja", "juna", "jula", "avgusta", "septembra", "oktobra", "novembra", "decembra"];
    return `${days[d.getUTCDay()]} ${d.getUTCDate()}. ${months[d.getUTCMonth()]} u ${openTime}`;
  })();

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay: 1.1 }}
      className="mt-4 flex justify-center"
    >
      <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-white text-sm">
        <Music className="w-4 h-4 text-white/70 flex-shrink-0" />
        <span>
          Sledeća igra počinje <strong>{dateLabel}</strong>
          {countdown && <span className="ml-1.5 font-mono text-white/80">- još {countdown}</span>}
        </span>
      </div>
    </motion.div>
  );
}

function GuestBanner() {
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem("guest_banner_dismissed") === "1");

  useEffect(() => {
    if (dismissed) return;
    // Show at most once per session, and only after real engagement:
    // 20s on the page or 60% scroll depth - whichever comes first.
    if (sessionStorage.getItem("guest_banner_shown") === "1") return;
    let shown = false;
    const show = () => {
      if (shown) return;
      shown = true;
      sessionStorage.setItem("guest_banner_shown", "1");
      setVisible(true);
    };
    const timer = setTimeout(show, 20000);
    const onScroll = () => {
      const depth = (window.scrollY + window.innerHeight) / document.body.scrollHeight;
      if (depth > 0.6) show();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", onScroll);
    };
  }, [dismissed]);

  const dismiss = () => {
    setDismissed(true);
    setVisible(false);
    sessionStorage.setItem("guest_banner_dismissed", "1");
  };

  if (dismissed || !visible) return null;

  return (
    <div className="fixed bottom-24 left-1/2 -translate-x-1/2 sm:left-6 sm:translate-x-0 sm:bottom-[calc(1.5rem+env(safe-area-inset-bottom))] z-40 w-[calc(100%-2rem)] max-w-sm">
      <motion.div
        role="dialog"
        aria-label="Napravite besplatan nalog"
        initial={{ y: 12, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="relative rounded-2xl border border-border bg-popover text-popover-foreground shadow-[0_20px_50px_-12px_rgba(0,0,0,0.5)] p-5"
      >
        <button
          onClick={dismiss}
          className="absolute top-3 right-3 p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          aria-label="Zatvori"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2.5 pr-8">
          <img src={leflowLogo} alt="" className="h-5 w-auto dark:invert select-none" draggable={false} />
          <p className="text-[15px] font-semibold leading-tight">Napravite besplatan nalog</p>
        </div>
        <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
          Pratite status svoje pesme, igrajte Pogodi Pesmu i dopisujte se sa drugim izvođačima.
        </p>

        <div className="mt-4 flex items-center gap-4">
          <Link href="/registracija">
            <Button size="sm" className="h-9 px-4">Napravi nalog</Button>
          </Link>
          <Link href="/prijava" className="text-sm text-muted-foreground hover:text-foreground underline-offset-4 hover:underline">
            Već imate nalog?
          </Link>
        </div>
      </motion.div>
    </div>
  );
}

export default function Home() {
  const [location] = useLocation();
  const { user } = useAuth();

  const { data: gameData } = useQuery<any>({
    queryKey: ["/api/game/today"],
    queryFn: async () => {
      const res = await apiRequest("GET", "/api/game/today");
      return res.json();
    },
    enabled: !!user && user.emailVerified === true,
    refetchInterval: 60000,
    staleTime: 30000,
  });
  const gameIsLive = gameData?.available === true && !gameData?.alreadyPlayed;
  
  const { data: cmsContent = [] } = useQuery<CmsContent[]>({
    queryKey: ["/api/cms/content", "home"],
    queryFn: async () => {
      const response = await fetch("/api/cms/content?page=home");
      if (!response.ok) {
        throw new Error(`Failed to load content: ${response.statusText}`);
      }
      const data = await response.json();
      // Ensure we always return an array
      return Array.isArray(data) ? data : [];
    },
  });

  const { data: testimonials = [] } = useQuery<Array<{ id: number; text: string; createdAt: string; username: string; avatarUrl: string | null }>>({
    queryKey: ["/api/testimonials"],
  });

  const { data: announcement } = useQuery<{ isActive: boolean; message: string }>({
    queryKey: ['/api/announcement'],
  });

  // Handle hash navigation for services section
  useEffect(() => {
    if (window.location.hash === "#usluge") {
      // Wait for layout to paint before scrolling
      setTimeout(() => {
        const element = document.getElementById("usluge");
        if (element) {
          element.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }, 100);
    }
  }, [location]);

  const getCmsValue = (section: string, key: string, fallback: string = "") => {
    return cmsContent.find(c => c.section === section && c.contentKey === key)?.contentValue || fallback;
  };
  // Offer cards. Title/description stay CMS-backed (same keys as before).
  const offers = [
    {
      kicker: "01",
      title: getCmsValue("services", "service_1_title", "Snimanje, mix i master"),
      description: getCmsValue("services", "service_1_description", "Snimanje vokala i instrumenata u akustički tretiranom studiju, pa mix i master"),
      features: [
        "Warm Audio WA-47 lampaški mikrofon",
        "Apollo Twin X interface i UAD plugin suite",
        "Yamaha HS8 monitori za precizan mix",
        "Finalni fajlovi u WAV i MP3 formatu",
      ],
      need: "gotov tekst i instrumental (ili referenca). Na snimanje dođite spremni.",
    },
    {
      kicker: "02",
      title: getCmsValue("services", "service_2_title", "Instrumentali i gotove pesme"),
      description: getCmsValue("services", "service_2_description", "Originalni bitovi ili kompletna produkcija vaše pesme"),
      features: [
        "Hip-Hop, Pop, R&B, Trap",
        "Stem fajlovi uz instrumental",
        "Ekskluzivna i neekskluzivna prava",
      ],
      need: "2-3 referentne pesme i par reči o zvuku koji želite.",
    },
    {
      kicker: "03",
      title: getCmsValue("services", "service_3_title", "Video produkcija"),
      description: getCmsValue("services", "service_3_description", "Snimanje i montaža muzičkih spotova"),
      features: [
        "4K snimanje",
        "Koncept i scenario spota",
        "Color grading i post-produkcija",
        "Verzije za YouTube i društvene mreže",
      ],
      need: "pesma i ideja za spot, ili par referentnih spotova.",
    },
  ];

  return (
    <div className="min-h-screen relative">
      {!user && <GuestBanner />}
      <SEO
        title="Studio LeFlow - Muzički Studio Beograd | Snimanje Pesama, Miks, Mastering"
        description="Muzički studio u Beogradu. Snimanje vokala, mix i mastering, instrumentali i video spotovi. Warm Audio WA-47, Apollo Twin X, UAD pluginovi."
        keywords={[
          "studio leflow",
          "leflow studio",
          "leflow",
          "leflow beograd",
          "studio leflow beograd",
          "leflow studio beograd",
          "muzički studio beograd",
          "muzicki studio beograd",
          "snimanje pesme beograd",
          "snimanje vokala beograd",
          "miks i mastering",
          "mix mastering beograd",
          "muzička produkcija",
          "muzicka produkcija",
          "audio produkcija beograd",
          "recording studio belgrade",
          "voice over studio",
          "podcast studio beograd",
          "producent muzike beograd",
          "beatmaker beograd",
          "snimanje pesme dorćol",
          "najbolji muzički studio beograd",
          "leflow music studio",
          "music studio belgrade"
        ]}
      />

      {/* Hero: headline on top, the studio photo below it fading into the page */}
      <section className="relative overflow-hidden">
        <div className="relative z-10 max-w-6xl mx-auto px-4 md:px-6 pt-10 md:pt-16 text-center">
          {announcement?.isActive && announcement.message && (
            <motion.div
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-destructive/15 border border-destructive/40 max-w-md mx-auto mb-8"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
              data-testid="badge-site-announcement"
            >
              <AlertCircle className="w-4 h-4 text-destructive flex-shrink-0" />
              <span className="text-sm font-medium text-center whitespace-pre-line">{announcement.message}</span>
            </motion.div>
          )}

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          >
            <EditableText
              page="home"
              section="hero"
              contentKey="title"
              value={getCmsValue("hero", "title", "Studio LeFlow")}
              as="h1"
              className="display-xl"
            />
            <EditableText
              page="home"
              section="hero"
              contentKey="subtitle"
              value={getCmsValue("hero", "subtitle", "Tvoja pesma. Radio-ready zvuk.")}
              as="p"
              className="mt-5 text-lg md:text-2xl text-muted-foreground font-medium max-w-2xl mx-auto"
            />
          </motion.div>

          <motion.div
            className="mt-9 flex flex-col sm:flex-row gap-3 justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.2 }}
          >
            <Link href="/kontakt" className="w-full sm:w-auto">
              <Button size="lg" className={`w-full sm:w-auto text-base px-8 py-6 ${CTA_GLOW}`} data-testid="button-book-session">
                Zakažite termin
                <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            </Link>
            <Link href="/projekti" className="w-full sm:w-auto">
              <Button size="lg" variant="outline" className="w-full sm:w-auto text-base px-8 py-6 bg-transparent" data-testid="button-view-projects">
                <Play className="mr-2 w-5 h-5" />
                Pogledaj projekte
              </Button>
            </Link>
            {user?.emailVerified && (
              <Link href="/igra" className="w-full sm:w-auto">
                <Button size="lg" variant="outline" className="w-full sm:w-auto text-base px-8 py-6 bg-transparent relative">
                  <Gamepad2 className="mr-2 w-5 h-5" />
                  Pogodi Pesmu
                  {gameIsLive && (
                    <span className="absolute -top-1.5 -right-1.5 flex items-center gap-0.5 bg-red-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                      <span className="relative flex h-1.5 w-1.5">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75" />
                        <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-white" />
                      </span>
                      LIVE
                    </span>
                  )}
                </Button>
              </Link>
            )}
          </motion.div>

          <p className="mt-6 font-mono text-xs text-muted-foreground tracking-wide flex flex-wrap justify-center gap-x-4 gap-y-1">
            <span>Odgovor u roku od 24h</span><span>2 besplatne revizije</span><span>Od 2020.</span>
          </p>

          <GameAnnouncement />
        </div>

        {/* LCP image (same small WebPs as before, preloaded in index.html) */}
        <div className="relative -mt-6 md:-mt-10 h-[44vh] md:h-[60vh] max-w-[1500px] mx-auto">
          <img
            src="/equipment/hero-studio-background.jpg"
            srcSet="/equipment/hero-studio-background-720.webp 720w, /equipment/hero-studio-background-1080.webp 1080w"
            sizes="100vw"
            alt="Studio LeFlow, Beograd"
            // @ts-expect-error - fetchpriority is valid HTML, React 18 types lag behind
            fetchpriority="high"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover grayscale opacity-80 [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_60%,transparent)] md:[mask-image:radial-gradient(ellipse_70%_75%_at_50%_55%,black_35%,transparent_78%)]"
          />
          <HeroSpectrum className="!opacity-50" />
        </div>
      </section>

      {user?.emailVerified && <ForYouToday gameData={gameData} />}

      <PlatformMarquee />

      <AboutStudio />

      <ServiceOffers offers={offers} />

      <BeforeAfterSection getCms={getCmsValue} />

      <ProcessSection />

      <ClientVoices testimonials={testimonials} />

      <HomeFaq />

      <ClosingCta getCms={getCmsValue} />
    </div>
  );
}
