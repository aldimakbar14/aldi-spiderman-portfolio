/* ==========================================================================
   ALDI PORTOFOLIO — scroll engine
   Act I  : pinned hero, scrub 0 → 6.04s, three-phrase reveal + parallax
   Act II : pinned missions reel, scrub 0 → 15.04s with three freeze-frames
   Both videos are re-encoded all-intra (every frame a keyframe), so
   currentTime seeks resolve in ~1 frame. Writes are coalesced per rAF
   and lerp-smoothed so motion stays silky at any scroll speed.
   ========================================================================== */

gsap.registerPlugin(ScrollTrigger);

const prefersReduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const isMobile = matchMedia("(max-width: 820px)").matches;

const heroVideo = document.getElementById("heroVideo");
const allVideo  = document.getElementById("allVideo");
const expVideo  = document.getElementById("expVideo");
const projVideo = document.getElementById("projVideo");
const projectsNextVideo = document.getElementById("projectsNextVideo");

/* --------------------------------------------------------------------------
   MISSION MAP — single source of truth for Act II.
   p: [start, end] of pinned-scroll progress.
   t: [videoFrom, videoTo] seconds. Equal values = freeze-frame plateau.
   panel: index of the comic panel that owns the plateau.
   -------------------------------------------------------------------------- */
const SEGMENTS = [
  { p: [0.00, 0.13], t: [1.00, 4.30] },              // mid-swing → wall-run (skips the reel's black opening)
  { p: [0.13, 0.32], t: [4.30, 4.30], panel: 0 },    // FREEZE · Mission 01
  { p: [0.32, 0.46], t: [4.30, 8.20] },              // wall-run → street chase
  { p: [0.46, 0.65], t: [8.20, 8.20], panel: 1 },    // FREEZE · Mission 02
  { p: [0.65, 0.78], t: [8.20, 12.0] },              // chase → above the clouds
  { p: [0.78, 0.95], t: [12.0, 12.0], panel: 2 },    // FREEZE · Mission 03
  { p: [0.95, 1.00], t: [12.0, 14.95] },             // float out → contact
];

/* --------------------------------------------------------------------------
   EXP SEGMENTS — single source of truth for Act III (experience).
   Same structure as MISSION SEGMENTS.
   -------------------------------------------------------------------------- */
const EXP_SEGMENTS = [
  { p: [0.00, 0.10], t: [0.00, 3.00] },              // opening frames (0-3 detik)
  { p: [0.10, 0.28], t: [3.00, 3.00], panel: 0 },    // FREEZE · Community Service (tahan di 3 detik)
  { p: [0.28, 0.42], t: [3.00, 8.00] },              // transisi (3-8 detik)
  { p: [0.42, 0.60], t: [8.00, 8.00], panel: 1 },    // FREEZE · Web Developer (tahan di 8 detik)
  { p: [0.60, 0.74], t: [8.00, 16.00] },             // transisi (8-16 detik)
  { p: [0.74, 0.90], t: [16.00, 16.00], panel: 2 },  // FREEZE · CFD Engineering (tahan di 16 detik)
  { p: [0.90, 1.00], t: [16.00, 23.30] },            // outro → contact (16-23.3 detik)
];

/* --------------------------------------------------------------------------
   PROJ SEGMENTS — slow, smooth card reveals over the Spiderman reel.
   629 frames @ 30fps ≈ 21s video. Longer transitions = smoother scroll.
   Freeze-frames land on the best action poses (rooftop, swing, dive).
   -------------------------------------------------------------------------- */
const PROJ_SEGMENTS = [
  { p: [0.00, 0.08], t: [0.00, 3.00] },
  { p: [0.08, 0.24], t: [3.00, 3.00], card: 0 },
  { p: [0.24, 0.35], t: [3.00, 5.00] },
  { p: [0.35, 0.50], t: [5.00, 5.00], card: 1 },
  { p: [0.50, 0.60], t: [5.00, 11.70] },
  { p: [0.60, 0.73], t: [11.70, 11.70], card: 2 },
  { p: [0.73, 0.82], t: [11.70, 16.00] },
  { p: [0.82, 0.91], t: [16.00, 16.00], card: 3 },
  { p: [0.91, 0.96], t: [16.00, 18.70] },
  { p: [0.96, 1.00], t: [18.70, 18.70], card: 4 },
];

const NEXT_PROJECT_SEGMENTS = [
  { p: [0.00, 0.12], t: [0.00, 3.80] },
  { p: [0.12, 0.34], t: [3.80, 3.80], card: 0 },
  { p: [0.34, 0.46], t: [3.80, 7.60] },
  { p: [0.46, 0.68], t: [7.60, 7.60], card: 1 },
  { p: [0.68, 0.80], t: [7.60, 11.40] },
  { p: [0.80, 0.94], t: [11.40, 11.40], card: 2 },
  { p: [0.94, 1.00], t: [11.40, 19.15] },
];

function videoTimeAt(progress, segments = SEGMENTS) {
  for (const s of segments) {
    if (progress <= s.p[1] || s === segments[segments.length - 1]) {
      const span = s.p[1] - s.p[0];
      const local = span === 0 ? 0 : gsap.utils.clamp(0, 1, (progress - s.p[0]) / span);
      return s.t[0] + (s.t[1] - s.t[0]) * local;
    }
  }
  return segments.at(-1).t[1];
}

/* --------------------------------------------------------------------------
   VIDEO SCRUBBER — one per video. Coalesces seeks into rAF, lerps toward
   the target time so fast flicks glide instead of stuttering.
   -------------------------------------------------------------------------- */
class Scrubber {
  constructor(video, smooth = 0.14) {
    this.video = video;
    this.target = 0;
    this.current = 0;
    this.smooth = smooth;
    this.ready = false;
    video.addEventListener("loadedmetadata", () => (this.ready = true), { once: true });
    if (video.readyState >= 1) this.ready = true;
    gsap.ticker.add(() => this.tick());
  }
  set(t) { this.target = t; }
  tick() {
    if (!this.ready) return;
    this.current += (this.target - this.current) * this.smooth;
    // guard against NaN / Infinity — only write finite values
    if (!isFinite(this.current)) return;
    // only write when the delta is worth a decode (~1/3 frame @24fps)
    if (Math.abs(this.video.currentTime - this.current) > 0.013) {
      this.video.currentTime = this.current;
    }
  }
}

/* --------------------------------------------------------------------------
   SPLIT TEXT — minimal char splitter for stagger reveals
   -------------------------------------------------------------------------- */
document.querySelectorAll("[data-split]").forEach((el) => {
  const frag = document.createDocumentFragment();
  el.childNodes.forEach((node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      [...node.textContent].forEach((ch) => {
        const span = document.createElement("span");
        span.className = "char";
        span.textContent = ch === " " ? " " : ch;
        frag.appendChild(span);
      });
    } else {
      frag.appendChild(node.cloneNode(true)); // keep <br>
    }
  });
  el.textContent = "";
  el.appendChild(frag);
});

/* --------------------------------------------------------------------------
   PRELOADER — wait for both scrub videos to buffer fully
   -------------------------------------------------------------------------- */
const loader = document.getElementById("loader");
const loaderBar = document.getElementById("loaderBar");
const loaderPct = document.getElementById("loaderPct");

function setupLazyVideos() {
  const videos = [...document.querySelectorAll("video[data-src]")];
  if (!videos.length) return;

  const load = (video) => {
    if (video.src) return;
    video.src = video.dataset.src;
    video.load();
  };

  if (!("IntersectionObserver" in window)) {
    videos.forEach(load);
    return;
  }

  const observer = new IntersectionObserver((entries, instance) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      load(entry.target);
      instance.unobserve(entry.target);
    });
  }, { rootMargin: "1200px 0px" });

  videos.forEach((video) => observer.observe(video));
}

function trackLoading(videos, onDone) {
  let shown = 0;
  const targets = videos.map(() => 0);

  videos.forEach((v, i) => {
    const update = () => {
      if (v.duration && v.buffered.length) {
        targets[i] = v.buffered.end(v.buffered.length - 1) / v.duration;
      }
    };
    ["progress", "canplaythrough", "loadeddata"].forEach((e) =>
      v.addEventListener(e, update)
    );
    v.load();
  });

  // tween the displayed number toward the real buffer state
  const iv = setInterval(() => {
    const real = (targets.reduce((a, b) => a + b, 0) / videos.length) * 100;
    shown += (real - shown) * 0.12;
    const pct = Math.round(shown);
    loaderBar.style.width = pct + "%";
    loaderPct.textContent = pct + "%";
    if (real > 99 && shown > 98.5) {
      clearInterval(iv);
      loaderBar.style.width = "100%";
      loaderPct.textContent = "100%";
      setTimeout(onDone, 350);
    }
  }, 60);

  // safety: never trap the user behind a stalled buffer readout
  setTimeout(() => { clearInterval(iv); onDone(); }, 12000);
}

let booted = false;
function boot() {
  if (booted) return;
  booted = true;
  loader.classList.add("is-done");
  loader.addEventListener("transitionend", () => loader.remove(), { once: true });
  if (!prefersReduced) initExperience();
}

if (prefersReduced) {
  loader.remove(); // static comic — no engine needed
} else {
  setupLazyVideos();
  trackLoading([heroVideo].filter(Boolean), boot);
}

/* ==========================================================================
   THE EXPERIENCE
   ========================================================================== */
function initExperience() {
  if (isMobile) document.body.classList.add("is-mobile");

  /* ---- Lenis smooth scroll, driven by GSAP's ticker ---- */
  const lenis = new Lenis({ lerp: 0.15, smoothWheel: true });
  window.lenis = lenis;
  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));

  /* ---- background music: user-controlled, starts only after interaction ---- */
  const music = document.getElementById("bgMusic");
  const soundToggle = document.getElementById("soundToggle");
  if (music && soundToggle) {
    music.volume = 0.35;
    const setMusicState = (isPlaying) => {
      soundToggle.classList.toggle("is-muted", !isPlaying);
      soundToggle.setAttribute("aria-label", isPlaying ? "Mute music" : "Play music");
      soundToggle.setAttribute("title", isPlaying ? "Mute music" : "Play music");
    };
    setMusicState(false);
    soundToggle.addEventListener("click", () => {
      if (music.paused) {
        music.play().then(() => setMusicState(true)).catch(() => setMusicState(false));
      } else {
        music.pause();
        setMusicState(false);
      }
    });
    music.addEventListener("ended", () => setMusicState(false));
  }

  /* ---- global scroll progress hairline ---- */
  gsap.to("#progressBar", {
    scaleX: 1,
    ease: "none",
    scrollTrigger: { start: 0, end: "max", scrub: 0.4 },
  });

  /* ---- web thread: left-edge flowing progress. A slightly laggier
     scrub than the hairline makes the fill visibly "flow" after you ---- */
  const thread = document.querySelector(".thread");
  gsap.to("#threadFill", {
    scaleY: 1,
    ease: "none",
    scrollTrigger: { start: 0, end: "max", scrub: 0.9 },
  });
  gsap.to("#threadBead", {
    y: () => thread.offsetHeight,
    ease: "none",
    scrollTrigger: { start: 0, end: "max", scrub: 0.9, invalidateOnRefresh: true },
  });

  /* ---- marquee belts: each track moves continuously on its own. The
     repeated spans make one full-span shift wrap seamlessly. ---- */
  const marquees = [
    ...document.querySelectorAll("#beltTrack, [id=\"beltTrackWhite\"], #beltTrackCertificate"),
  ].map((track) => gsap.to(track, {
    xPercent: -100 / track.children.length,
    ease: "none",
    duration: 14,
    repeat: -1,
  }));

  /* Scrolling can add energy, but never pauses the baseline movement. */
  let marqueeSettle;
  let lastMarqueeBoost = 0;
  ScrollTrigger.create({
    start: 0,
    end: "max",
    onUpdate(self) {
      const now = performance.now();
      if (now - lastMarqueeBoost < 60) return;
      lastMarqueeBoost = now;
      const boost = gsap.utils.clamp(0.65, 3, 1 + Math.abs(self.getVelocity()) / 250);
      marqueeSettle?.kill();
      marquees.forEach((marquee) => marquee.timeScale(boost));
      marqueeSettle = gsap.to(marquees, { timeScale: 1, duration: 1.4, ease: "power2.out" });
    },
  });

  buildHero();
  const missionsST = isMobile ? (buildMissionsMobile(), null) : buildMissionsDesktop();
  const experienceST = isMobile ? (buildExperienceMobile(), null) : buildExperienceDesktop();
  const projectsST = isMobile ? (buildProjectsMobile(), null) : buildProjectsDesktop();
  const nextProjectsST = isMobile
    ? (buildNextProjectsMobile(), null)
    : buildNextProjectsDesktop();
  buildContact();
  buildMicroInteractions(lenis);
  if (missionsST) buildRail(lenis, missionsST, experienceST, projectsST);

  // re-measure once media + fonts have real sizes
  addEventListener("load", () => ScrollTrigger.refresh());
  document.fonts?.ready.then(() => ScrollTrigger.refresh());
}

/* ==========================================================================
   ACT I — HERO
   ========================================================================== */
function buildHero() {
  const scrub = new Scrubber(heroVideo, 0.16);
  const heroDur = 6.0; // hero-scrub.mp4 duration (6.04s, keep off the tail)

  /* Phrase timelines — played/reversed at scroll checkpoints so the motion
     itself stays time-based (slow, eased) while position stays scroll-true. */
  const p1 = gsap.timeline({ paused: true })
    .fromTo("#phrase1", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.7, ease: "power2.out" })
    .from("#phrase1 .caption-box", { y: 44, rotate: -6, duration: 1.1, ease: "power3.out" }, "<");

  const p3 = gsap.timeline({ paused: true })
    .fromTo("#phrase3", { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.5, ease: "power2.out" })
    .from(".hero__pre", { y: 26, autoAlpha: 0, duration: 0.9, ease: "power2.out" }, "<")
    .from(".hero__alias", { scale: 1.35, autoAlpha: 0, duration: 1.2, ease: "expo.out" }, "<0.12")
    .from(".hero__role", { y: 30, autoAlpha: 0, duration: 1.0, ease: "power2.out" }, "<0.35");

  /* Phrase windows across pin progress. The reveal lands on the CRACK
     moment in the footage (~4s / 6s ≈ 0.66 of the video). */
  const windows = [
    { tl: p1, on: 0.05, off: 0.48 },
    { tl: p3, on: 0.66, off: 1.01 }, // stays on through the pin's end
  ];

  const alias = document.querySelector(".hero__alias");
  let crackFired = false;

  ScrollTrigger.create({
    trigger: "#hero",
    start: "top top",
    end: () => "+=" + innerHeight * 4.2,
    pin: "#heroStage",
    scrub: true,
    invalidateOnRefresh: true,
    onUpdate(self) {
      const p = self.progress;
      scrub.set(p * heroDur);

      windows.forEach(({ tl, on, off }) => {
        const inside = p >= on && p < off;
        if (inside && !tl.isActive() && tl.progress() === 0) tl.play();
        if (!inside && tl.progress() > 0) tl.reverse();
      });

      // one-shot flash + chromatic glitch as the mask cracks
      if (p > 0.66 && !crackFired) {
        crackFired = true;
        flash("#heroFlash");
        alias.classList.add("is-glitching");
        gsap.delayedCall(0.9, () => alias.classList.remove("is-glitching"));
      }
      if (p < 0.6) crackFired = false;

      // dim the stage over the pin's final stretch so the next act reads
      // as a continuation — capped below 1 so the shatter frame keeps
      // faint texture while it scrolls away (never a solid black wall)
      gsap.set("#heroFade", { opacity: 0.8 * gsap.utils.clamp(0, 1, (p - 0.9) / 0.1) });

      // scroll hint dies as soon as the story starts
      gsap.to("#heroHint", { autoAlpha: p < 0.03 ? 1 : 0, duration: 0.4, overwrite: "auto" });
    },
  });

  /* ---- EXTREMELY noticeable multi-layer parallax ----
     Back field drifts, shards swim, front strokes tear past —
     three distinctly different speeds against the video plane. */
  if (!isMobile) {
    const layers = [
      { el: ".hero__layer--back",  y: -8 },
      { el: ".hero__layer--mid",   y: -34 },
      { el: ".hero__layer--front", y: -75 },
    ];
    layers.forEach(({ el, y }) => {
      gsap.to(el, {
        yPercent: y,
        ease: "none",
        scrollTrigger: {
          trigger: "#hero",
          start: "top top",
          end: () => "+=" + innerHeight * 4.2,
          scrub: 0.6,
        },
      });
    });

    // shards also rotate independently for depth
    gsap.utils.toArray(".shard").forEach((shard, i) => {
      gsap.to(shard, {
        rotate: "+=" + (i % 2 ? -38 : 38),
        yPercent: -30 - i * 14,
        ease: "none",
        scrollTrigger: {
          trigger: "#hero",
          start: "top top",
          end: () => "+=" + innerHeight * 4.2,
          scrub: 1 + i * 0.25,
        },
      });
    });

    /* mouse parallax — same layers, subtle counter-drift */
    const quicks = layers.map(({ el }, i) => ({
      x: gsap.quickTo(el, "x", { duration: 0.9, ease: "power3.out" }),
      y2: gsap.quickTo(el, "y", { duration: 0.9, ease: "power3.out" }),
      depth: (i + 1) * 9,
    }));
    document.getElementById("heroStage").addEventListener("pointermove", (e) => {
      const nx = e.clientX / innerWidth - 0.5;
      const ny = e.clientY / innerHeight - 0.5;
      quicks.forEach(({ x, y2, depth }) => { x(nx * depth * 2); y2(ny * depth); });
    });
  } else {
    // mobile: hero still scrubs (all-intra plays nice), parallax reduced
    gsap.to(".hero__layer--mid", {
      yPercent: -20, ease: "none",
      scrollTrigger: { trigger: "#hero", start: "top top", end: () => "+=" + innerHeight * 4.2, scrub: 0.6 },
    });
  }
}

/* ==========================================================================
   ACT II — MISSIONS (desktop: pinned scrub + freeze-frames)
   ========================================================================== */
function buildMissionsDesktop() {
  const scrub = new Scrubber(allVideo, 0.14);
  const panels = gsap.utils.toArray(".missions .panel");

  // seed the reel at its first visible frame so the stage never scrolls
  // into view showing the footage's black opening
  const t0 = videoTimeAt(0);
  scrub.current = scrub.target = t0;
  allVideo.currentTime = t0;

  /* Build one enter-timeline per panel: comic treatment + staggered frame */
  const panelTls = panels.map((panel) => {
    const tl = gsap.timeline({ paused: true });
    tl.set(panel, { visibility: "visible" })
      .fromTo("#halftone", { opacity: 0 }, { opacity: 0.55, duration: 0.8, ease: "power2.out" }, 0)
      .fromTo("#misprint", { opacity: 0 }, { opacity: 0.4, duration: 0.8, ease: "power2.out" }, 0.08)
      .fromTo(panel.querySelector(".panel__frame"),
        { y: 90, rotate: -4, autoAlpha: 0 },
        { y: 0, rotate: -1, autoAlpha: 1, duration: 1.2, ease: "power3.out" }, 0.15)
      .from(panel.querySelectorAll(".panel__eyebrow, .char"), {
        yPercent: 110, autoAlpha: 0,
        stagger: { each: 0.03 },
        duration: 0.9, ease: "power3.out",
      }, 0.3)
      .from(panel.querySelectorAll(".panel__desc, .panel__tags li, .panel__cta, .arsenal li"), {
        y: 26, autoAlpha: 0,
        stagger: 0.08,
        duration: 0.9, ease: "power2.out",
      }, 0.55);

    const pow = panel.querySelector(".pow");
    if (pow) {
      tl.fromTo(pow,
        { scale: 0.4, rotate: -20, autoAlpha: 0 },
        { scale: 1, rotate: -8, autoAlpha: 1, duration: 0.7, ease: "back.out(2.2)" }, 0.5);
    }
    tl.eventCallback("onReverseComplete", () => gsap.set(panel, { visibility: "hidden" }));
    return tl;
  });

  const freezeFired = SEGMENTS.map(() => false);

  return ScrollTrigger.create({
    trigger: "#missions",
    start: "top top",
    end: () => "+=" + innerHeight * 7,
    pin: "#missionsStage",
    scrub: true,
    invalidateOnRefresh: true,
    onUpdate(self) {
      const p = self.progress;
      scrub.set(videoTimeAt(p));

      SEGMENTS.forEach((seg, i) => {
        if (seg.panel === undefined) return;
        const inside = p >= seg.p[0] && p < seg.p[1];
        const tl = panelTls[seg.panel];

        if (inside) {
          if (!freezeFired[i]) {
            freezeFired[i] = true;
            flash("#missionFlash"); // freeze-frame snap
          }
          if (tl.progress() === 0 && !tl.isActive()) tl.play();
        } else {
          freezeFired[i] = false;
          if (tl.progress() > 0) tl.reverse();
        }
      });
    },
  });
}

/* ==========================================================================
   ACT II — MISSIONS (mobile: sticky video + autoplay segments per checkpoint)
   ========================================================================== */
function buildMissionsMobile() {
  const panels = gsap.utils.toArray(".missions .panel");
  let playToken = 0;

  allVideo.currentTime = 1.0; // skip the reel's black opening

  /* play [from → to] once, then hold the frame */
  function playSegment(from, to) {
    const token = ++playToken;
    allVideo.currentTime = from;
    allVideo.play().catch(() => {});
    const check = () => {
      if (token !== playToken) return;         // superseded by a newer segment
      if (allVideo.currentTime >= to) { allVideo.pause(); return; }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  }

  const stops = SEGMENTS.filter((s) => s.panel !== undefined).map((s) => s.t[0]);

  panels.forEach((panel, i) => {
    // reveal panels as ordinary scroll entrances
    gsap.from(panel.querySelector(".panel__frame"), {
      y: 70, autoAlpha: 0, rotate: -4,
      duration: 1.2, ease: "power3.out",
      scrollTrigger: { trigger: panel, start: "top 72%" },
    });
    // ride the video to this panel's freeze point when it approaches
    ScrollTrigger.create({
      trigger: panel,
      start: "top 90%",
      onEnter: () => playSegment(i === 0 ? 1.0 : stops[i - 1], stops[i]),
    });
    // comic treatment while a panel is on screen
    ScrollTrigger.create({
      trigger: panel,
      start: "top 60%",
      end: "bottom 40%",
      onToggle: ({ isActive }) => {
        gsap.to("#halftone", { opacity: isActive ? 0.55 : 0, duration: 0.6 });
        gsap.to("#misprint", { opacity: isActive ? 0.4 : 0, duration: 0.6 });
      },
    });
  });
}

/* ===========================================================================
   ACT III — EXPERIENCE (desktop: pinned scrub + freeze-frames)
   =========================================================================== */
function buildExperienceDesktop() {
  const scrub = new Scrubber(expVideo, 0.14);
  const panels = gsap.utils.toArray(".exp-panel--01, .exp-panel--02, .exp-panel--03");
  const firstTime = videoTimeAt(0, EXP_SEGMENTS);
  scrub.current = scrub.target = firstTime;
  expVideo.currentTime = firstTime;

  const panelTls = panels.map((panel) => {
    const tl = gsap.timeline({ paused: true });
    tl.set(panel, { visibility: "visible" })
      .fromTo("#expHalftone", { opacity: 0 }, { opacity: 0.55, duration: 0.8, ease: "power2.out" }, 0)
      .fromTo("#expMisprint", { opacity: 0 }, { opacity: 0.4, duration: 0.8, ease: "power2.out" }, 0.08)
      .fromTo(panel.querySelector(".panel__frame"),
        { y: 90, rotate: -4, autoAlpha: 0 },
        { y: 0, rotate: -1, autoAlpha: 1, duration: 1.2, ease: "power3.out" }, 0.15)
      .from(panel.querySelectorAll(".panel__eyebrow, .char"), {
        yPercent: 110, autoAlpha: 0, stagger: { each: 0.03 }, duration: 0.9, ease: "power3.out",
      }, 0.3)
      .from(panel.querySelectorAll(".panel__org, .panel__date, .panel__list li"), {
        y: 26, autoAlpha: 0, stagger: 0.06, duration: 0.85, ease: "power2.out",
      }, 0.55);
    const pow = panel.querySelector(".pow");
    if (pow) tl.fromTo(pow, { scale: 0.4, rotate: -20, autoAlpha: 0 },
      { scale: 1, rotate: -8, autoAlpha: 1, duration: 0.7, ease: "back.out(2.2)" }, 0.5);
    tl.eventCallback("onReverseComplete", () => gsap.set(panel, { visibility: "hidden" }));
    return tl;
  });

  const freezeFired = EXP_SEGMENTS.map(() => false);
  return ScrollTrigger.create({
    trigger: "#experience", start: "top top", end: () => "+=" + innerHeight * 7,
    pin: "#experienceStage", scrub: true, invalidateOnRefresh: true,
    onUpdate(self) {
      const p = self.progress;
      scrub.set(videoTimeAt(p, EXP_SEGMENTS));
      EXP_SEGMENTS.forEach((seg, i) => {
        if (seg.panel === undefined) return;
        const inside = p >= seg.p[0] && p < seg.p[1];
        const tl = panelTls[seg.panel];
        if (inside) {
          if (!freezeFired[i]) { freezeFired[i] = true; flash("#expFlash"); }
          if (tl.progress() === 0 && !tl.isActive()) tl.play();
        } else {
          freezeFired[i] = false;
          if (tl.progress() > 0) tl.reverse();
        }
      });
    },
  });
}

/* ===========================================================================
   ACT III — EXPERIENCE (mobile: sticky video + autoplay segments)
   =========================================================================== */
function buildExperienceMobile() {
  const panels = gsap.utils.toArray(".exp-panel--01, .exp-panel--02, .exp-panel--03");
  let playToken = 0;
  expVideo.currentTime = 0;
  function playSegment(from, to) {
    const token = ++playToken;
    expVideo.currentTime = from;
    expVideo.play().catch(() => {});
    const check = () => {
      if (token !== playToken) return;
      if (expVideo.currentTime >= to) { expVideo.pause(); return; }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  }
  const stops = EXP_SEGMENTS.filter((s) => s.panel !== undefined).map((s) => s.t[0]);
  panels.forEach((panel, i) => {
    gsap.from(panel.querySelector(".panel__frame"), {
      y: 70, autoAlpha: 0, rotate: -4, duration: 1.2, ease: "power3.out",
      scrollTrigger: { trigger: panel, start: "top 72%" },
    });
    ScrollTrigger.create({ trigger: panel, start: "top 90%",
      onEnter: () => playSegment(i === 0 ? 0 : stops[i - 1], stops[i]) });
    ScrollTrigger.create({ trigger: panel, start: "top 60%", end: "bottom 40%",
      onToggle: ({ isActive }) => {
        gsap.to("#expHalftone", { opacity: isActive ? 0.55 : 0, duration: 0.6 });
        gsap.to("#expMisprint", { opacity: isActive ? 0.4 : 0, duration: 0.6 });
      },
    });
  });
}

/* ==========================================================================
   ACT IV — PROJECTS (desktop: pinned video + staggered card reveals)
   Video scrubs slowly; cards stagger in from offscreen with rotation,
   landing on positions that avoid the centre of the frame.
   ========================================================================== */
function buildProjectsDesktop() {
  const projVideo = document.getElementById("projVideo");
  if (!projVideo) return null;
  const scrub = new Scrubber(projVideo, 0.12);
  const cards = gsap.utils.toArray(".projects .pj-card");
  const firstTime = videoTimeAt(0, PROJ_SEGMENTS);
  scrub.current = scrub.target = firstTime;
  projVideo.currentTime = firstTime;

  /* Each card gets its own timeline — effects (halftone, misprint) are
     INSIDE the timeline, exactly like Mission 01/02/03, so they reverse
     automatically with the card. Only the freeze-flash is external. */
  const cardAngles = [-4, 4, 3, -4, -3];
  const cardTls = cards.map((card, i) => {
    const frame = card.querySelector(".pj-card__frame");
    const chars = card.querySelectorAll(".pj-card__title .char");
    const extras = card.querySelectorAll(".pj-card__desc, .pj-card__cta");

    const tl = gsap.timeline({ paused: true });
    tl.set(card, { visibility: "visible" })
      // Effects — tied to card lifecycle (like missions)
      .to("#projHalftone", { opacity: 0.50, duration: 0.8, ease: "power2.out" }, 0)
      .to("#projMisprint",  { opacity: 0.35, duration: 0.8, ease: "power2.out" }, 0.08)
      // Card frame entrance
      .fromTo(frame,
        { y: 90, rotate: cardAngles[i], autoAlpha: 0 },
        { y: 0, rotate: 0, autoAlpha: 1, duration: 1.2, ease: "power3.out" }, 0.15)
      // Title chars
      .fromTo(Array.from(chars), {
        yPercent: 110, autoAlpha: 0,
      }, {
        yPercent: 0, autoAlpha: 1, stagger: { each: 0.03 }, duration: 0.9, ease: "power3.out",
      }, 0.3)
      // Description + CTA
      .fromTo(Array.from(extras), {
        y: 26, autoAlpha: 0,
      }, {
        y: 0, autoAlpha: 1, stagger: 0.06, duration: 0.85, ease: "power2.out",
      }, 0.45);

    // On reverse complete → reset effects + hide card
    tl.eventCallback("onReverseComplete", () => {
      gsap.set(card, { visibility: "hidden" });
      gsap.set("#projHalftone", { opacity: 0 });
      gsap.set("#projMisprint",  { opacity: 0 });
    });

    return tl;
  });

  // Hide all cards before first trigger
  gsap.set(cards, { visibility: "hidden" });

  const freezeFired = PROJ_SEGMENTS.map(() => false);

  return ScrollTrigger.create({
    trigger: "#projects",
    start: "top top",
    end: () => "+=" + innerHeight * 9,
    pin: "#projectsStage",
    scrub: true,
    invalidateOnRefresh: true,
    onUpdate(self) {
      const p = self.progress;
      scrub.set(videoTimeAt(p, PROJ_SEGMENTS));

      PROJ_SEGMENTS.forEach((seg, i) => {
        if (seg.card === undefined) return;
        const inside = p >= seg.p[0] && p < seg.p[1];
        const tl = cardTls[seg.card];

        if (inside) {
          if (!freezeFired[i]) {
            freezeFired[i] = true;
            // Force-hide all OTHER cards instantly (like missions do)
            cardTls.forEach((other, j) => {
              if (j !== seg.card && other.progress() > 0) {
                other.pause(0);
                gsap.set(cards[j], { visibility: "hidden" });
              }
            });
            flash("#projFlash"); // white freeze-flash (instant, outside timeline)
          }
          if (tl.progress() === 0 && !tl.isActive()) tl.play();
        } else {
          freezeFired[i] = false;
          if (tl.progress() > 0 && !tl.isActive()) tl.reverse();
        }
      });
    },
  });
}

/* ==========================================================================
   ACT IV — PROJECTS (mobile: sticky video + sequential cards)
   ========================================================================== */
function buildProjectsMobile() {
  const projVideo = document.getElementById("projVideo");
  if (!projVideo) return;
  const cards = gsap.utils.toArray(".projects .pj-card");
  let playToken = 0;
  projVideo.currentTime = 0;
  function playSegment(from, to) {
    const token = ++playToken;
    projVideo.currentTime = from;
    projVideo.play().catch(() => {});
    const check = () => {
      if (token !== playToken) return;
      if (projVideo.currentTime >= to) { projVideo.pause(); return; }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  }
  const stops = PROJ_SEGMENTS.filter((s) => s.card !== undefined).map((s) => s.t[0]);
  cards.forEach((card, i) => {
    gsap.from(card.querySelector(".pj-card__frame"), {
      y: 70, autoAlpha: 0, rotate: -4, duration: 1.1, ease: "power3.out",
      scrollTrigger: { trigger: card, start: "top 72%" },
    });
    ScrollTrigger.create({ trigger: card, start: "top 90%",
      onEnter: () => playSegment(i === 0 ? 0 : stops[i - 1], stops[i]) });
    ScrollTrigger.create({ trigger: card, start: "top 60%", end: "bottom 40%",
      onToggle: ({ isActive }) => {
        gsap.to("#projHalftone", { opacity: isActive ? 0.45 : 0, duration: 0.6 });
        gsap.to("#projMisprint", { opacity: isActive ? 0.3 : 0, duration: 0.6 });
      },
    });
  });
}


/* ==========================================================================
   ACT V — CERTIFICATE ARCHIVE
   ========================================================================== */
function buildNextProjectsDesktop() {
  if (!projectsNextVideo) return null;
  const scrub = new Scrubber(projectsNextVideo, 0.14);
  const cards = gsap.utils.toArray(".projects-next__card");
  const angles = [-4, 4, -3];
  const firstTime = videoTimeAt(0, NEXT_PROJECT_SEGMENTS);
  scrub.current = scrub.target = firstTime;
  projectsNextVideo.currentTime = firstTime;

  const cardTls = cards.map((card, i) => {
    const tl = gsap.timeline({ paused: true });
    tl.set(card, { visibility: "visible" })
      .to("#certHalftone", { opacity: 0.50, duration: 0.8, ease: "power2.out" }, 0)
      .to("#certMisprint", { opacity: 0.35, duration: 0.8, ease: "power2.out" }, 0.08)
      .fromTo(card, { y: 90, rotate: angles[i], autoAlpha: 0 }, { y: 0, rotate: 0, autoAlpha: 1, duration: 1.2, ease: "power3.out" }, 0.15)
      .from(card.querySelectorAll(".projects-next__card-image, h3"), { y: 26, autoAlpha: 0, stagger: 0.06, duration: 0.85, ease: "power3.out" }, 0.3)
      .from(card.querySelectorAll(".projects-next__index, .projects-next__card-body p, .projects-next__card-body a"), { y: 26, autoAlpha: 0, stagger: 0.06, duration: 0.85, ease: "power2.out" }, 0.48);
    tl.eventCallback("onReverseComplete", () => gsap.set(card, { visibility: "hidden" }));
    return tl;
  });
  gsap.set(cards, { visibility: "hidden" });
  gsap.set("#certHalftone, #certMisprint", { opacity: 0 });

  return ScrollTrigger.create({
    trigger: "#projects-next",
    start: "top top",
    end: () => "+=" + innerHeight * 6,
    pin: "#projectsNextStage",
    scrub: true,
    invalidateOnRefresh: true,
    onUpdate(self) {
      const p = self.progress;
      scrub.set(videoTimeAt(p, NEXT_PROJECT_SEGMENTS));
      const activeSegment = NEXT_PROJECT_SEGMENTS.find((segment) => segment.card !== undefined && p >= segment.p[0] && p < segment.p[1]);
      const activeCard = activeSegment ? activeSegment.card : -1;
      cardTls.forEach((tl, i) => {
        if (i === activeCard) {
          if (tl.progress() === 0 && !tl.isActive()) {
            cardTls.forEach((other, j) => {
              if (j !== i && other.progress() > 0) {
                other.pause(0);
                gsap.set(cards[j], { visibility: "hidden" });
              }
            });
            tl.play();
            flash("#certFlash");
          }
        } else if (tl.progress() > 0 && !tl.isActive()) {
          tl.reverse();
        }
      });
    },
  });
}

function buildNextProjectsMobile() {
  if (!projectsNextVideo) return;
  const cards = gsap.utils.toArray(".projects-next__card");
  const stops = [0, 6.4, 12.8];
  let token = 0;
  const playTo = (from, to) => {
    const current = ++token;
    projectsNextVideo.currentTime = from;
    projectsNextVideo.play().catch(() => {});
    const check = () => {
      if (current !== token) return;
      if (projectsNextVideo.currentTime >= to) {
        projectsNextVideo.pause();
        return;
      }
      requestAnimationFrame(check);
    };
    requestAnimationFrame(check);
  };
  cards.forEach((card, i) => {
    gsap.fromTo(card, { autoAlpha: 0, y: 40 }, {
      autoAlpha: 1, y: 0, duration: 0.8, ease: "power3.out",
      scrollTrigger: { trigger: card, start: "top 78%" },
    });
    ScrollTrigger.create({
      trigger: card,
      start: "top 88%",
      onEnter: () => playTo(stops[i], stops[i] + 6.2),
    });
  });
}

function buildRail(lenis, missionsST, experienceST, projectsST) {
  const dots = gsap.utils.toArray(".rail__dot");
  const plateaus = SEGMENTS.filter((s) => s.panel !== undefined);
  const expPlateaus = EXP_SEGMENTS.filter((s) => s.panel !== undefined);
  const missionLen = () => missionsST.end - missionsST.start;
  const expLen = () => experienceST ? experienceST.end - experienceST.start : innerHeight * 7;
  const projLen = () => projectsST ? projectsST.end - projectsST.start : innerHeight * 9;
  const contactTop = () => document.getElementById("contact").getBoundingClientRect().top + window.scrollY;
  const experienceTop = () => document.getElementById("experience").getBoundingClientRect().top + window.scrollY;
  const projectsTop = () => document.getElementById("projects").getBoundingClientRect().top + window.scrollY;
  const certificatesTop = () => document.getElementById("projects-next").getBoundingClientRect().top + window.scrollY;

  const targets = () => [
    0,
    ...plateaus.map((s) => missionsST.start + missionLen() * ((s.p[0] + s.p[1]) / 2)),
    experienceTop() + expLen() * 0.5,
    projectsTop() + projLen() * 0.5,
    certificatesTop(),
    contactTop(),
  ];
  const thresholds = () => [
    0,
    ...plateaus.map((s) => missionsST.start + missionLen() * s.p[0]),
    experienceTop() - innerHeight * 0.5,
    projectsTop() - innerHeight * 0.5,
    certificatesTop() - innerHeight * 0.5,
    contactTop() - innerHeight * 0.5,
  ];
  dots.forEach((dot, i) => dot.addEventListener("click", () => lenis.scrollTo(targets()[i], { duration: 1.8 })));
  function setActive() {
    const y = window.scrollY + innerHeight * 0.35;
    let active = 0;
    thresholds().forEach((t, i) => { if (y >= t) active = i; });
    dots.forEach((d, i) => d.classList.toggle("is-active", i === active));
  }
  ScrollTrigger.create({ start: 0, end: "max", onUpdate: setActive });
  setActive();
}

/* ==========================================================================
   OUTRO / CONTACT
   ========================================================================== */
function buildContact() {
  const tl = gsap.timeline({
    scrollTrigger: { trigger: "#contact", start: "top 65%" },
  });
  tl.from(".contact__continued", { y: 40, autoAlpha: 0, duration: 0.9, ease: "power3.out" })
    .from(".contact__title .char", {
      yPercent: 115, autoAlpha: 0,
      stagger: { each: 0.025 },
      duration: 1.1, ease: "power3.out",
    }, "-=0.5")
    .from(".contact__sub", { y: 24, autoAlpha: 0, duration: 0.9, ease: "power2.out" }, "-=0.7")
    .from(".contact__mail", { y: 30, autoAlpha: 0, duration: 1.0, ease: "power2.out" }, "-=0.6")
    .from(".footer", { autoAlpha: 0, duration: 1.2, ease: "power2.out" }, "-=0.4");
}

/* ==========================================================================
   MICRO-INTERACTIONS
   ========================================================================== */
function buildMicroInteractions(lenis) {
  /* Smooth navigation for in-page links (including Mission → Experience). */
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", (event) => {
      const id = link.getAttribute("href");
      const target = document.querySelector(id);
      if (!target) return;
      event.preventDefault();
      lenis.scrollTo(target, { duration: 1.4, offset: 0 });
    });
  });

  if (isMobile) return; // hover-driven — pointless on touch

  /* magnetic pull on buttons */
  document.querySelectorAll(".magnetic").forEach((btn) => {
    const inner = btn.querySelector(".magnetic__inner");
    const xTo = gsap.quickTo(inner, "x", { duration: 0.5, ease: "power3.out" });
    const yTo = gsap.quickTo(inner, "y", { duration: 0.5, ease: "power3.out" });
    btn.addEventListener("pointermove", (e) => {
      const r = btn.getBoundingClientRect();
      xTo((e.clientX - r.left - r.width / 2) * 0.35);
      yTo((e.clientY - r.top - r.height / 2) * 0.35);
    });
    btn.addEventListener("pointerleave", () => { xTo(0); yTo(0); });
  });
}

/* ==========================================================================
   UTIL — freeze-frame white flash
   ========================================================================== */
function flash(sel) {
  gsap.fromTo(sel, { opacity: 0.85 }, { opacity: 0, duration: 0.55, ease: "power2.out" });
}
