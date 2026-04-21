/* ================================================================
   LODKA — Concept deck
   Scroll-driven canvas sequences + scroll-driven text overlays
   (text reveals late, layered on top of canvas animation).
   ================================================================ */

(() => {
  const prefersReduced = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  /* -------- math helpers -------- */
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const mapRange = (v, inA, inB) => clamp01((v - inA) / (inB - inA || 1));
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeOutExpo = (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t));

  /* ================================================================
     1. Word-split for .split-words titles (editorial stagger)
  ================================================================ */
  document.querySelectorAll(".split-words").forEach((el) => {
    const text = el.textContent.trim();
    const words = text.split(/\s+/);
    el.innerHTML = words
      .map((w, i) => {
        const delay = (i * 0.04).toFixed(2);
        return `<span class="word-mask"><span class="word" style="transition-delay:${delay}s">${w}</span></span>`;
      })
      .join(" ");
  });

  /* ================================================================
     2. IntersectionObserver reveals — for everything EXCEPT
        elements inside [data-scroll-driven] sections.
        Those are driven by scroll progress below.
  ================================================================ */
  const revealSelector = [
    ".reveal-up",
    ".blur-in",
    ".split-words",
    ".mask-up",
    '[data-reveal="mask"]',
  ].join(",");

  const revealEls = Array.from(
    document.querySelectorAll(revealSelector)
  ).filter((el) => !el.closest("[data-scroll-driven]"));

  if ("IntersectionObserver" in window && !prefersReduced) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15, rootMargin: "0px 0px -40px 0px" }
    );
    revealEls.forEach((el) => io.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("in"));
  }

  /* ================================================================
     3. Canvas scroll-sequence — Apple-style frame player
  ================================================================ */
  class ScrollSequence {
    constructor({ canvas, section, framesPath, frameCount, framePadding = 4, onProgress }) {
      this.canvas = canvas;
      this.section = section;
      this.framesPath = framesPath;
      this.frameCount = frameCount;
      this.framePadding = framePadding;
      this.onProgress = onProgress;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.images = new Array(frameCount);
      this.currentFrame = -1;
      this.firstFrameReady = false;
      this.ticking = false;

      this.resize = this.resize.bind(this);
      this.onScroll = this.onScroll.bind(this);
    }

    init() {
      this.resize();
      window.addEventListener("resize", this.resize, { passive: true });
      window.addEventListener("scroll", this.onScroll, { passive: true });

      const priority = [0, this.frameCount - 1, Math.floor(this.frameCount / 2)];
      priority.forEach((i) => this.loadFrame(i, true));
      for (let i = 0; i < this.frameCount; i++) {
        if (priority.includes(i)) continue;
        this.loadFrame(i, false);
      }
      this.onScroll();
    }

    frameSrc(i) {
      const n = String(i + 1).padStart(this.framePadding, "0");
      return `${this.framesPath}/${n}.jpg`;
    }

    loadFrame(i, isPriority) {
      if (this.images[i]) return;
      const img = new Image();
      img.decoding = "async";
      if (isPriority) img.fetchPriority = "high";
      img.src = this.frameSrc(i);
      img.onload = () => {
        if (!this.firstFrameReady) {
          this.firstFrameReady = true;
          this.onScroll();
        }
      };
      this.images[i] = img;
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const { clientWidth, clientHeight } = this.canvas;
      this.canvas.width = Math.round(clientWidth * dpr);
      this.canvas.height = Math.round(clientHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (this.currentFrame >= 0) this.render(this.currentFrame, true);
    }

    onScroll() {
      if (this.ticking) return;
      this.ticking = true;
      requestAnimationFrame(() => {
        this.ticking = false;
        const rect = this.section.getBoundingClientRect();
        const vh = window.innerHeight;
        const total = rect.height - vh;
        const scrolled = Math.min(Math.max(-rect.top, 0), total);
        const progress = total > 0 ? scrolled / total : 0;

        if (this.onProgress) this.onProgress(progress);

        const frameIdx = Math.min(
          this.frameCount - 1,
          Math.max(0, Math.round(progress * (this.frameCount - 1)))
        );
        if (frameIdx !== this.currentFrame) this.render(frameIdx);
      });
    }

    render(frameIdx) {
      let img = this.images[frameIdx];
      if (!img || !img.complete || !img.naturalWidth) {
        for (let d = 1; d < this.frameCount; d++) {
          const a = this.images[frameIdx - d];
          if (a && a.complete && a.naturalWidth) { img = a; break; }
          const b = this.images[frameIdx + d];
          if (b && b.complete && b.naturalWidth) { img = b; break; }
        }
      }
      if (!img || !img.complete || !img.naturalWidth) return;

      this.currentFrame = frameIdx;

      const cw = this.canvas.clientWidth;
      const ch = this.canvas.clientHeight;
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const canvasRatio = cw / ch;
      const imgRatio = iw / ih;
      let dw, dh, dx, dy;
      if (imgRatio > canvasRatio) {
        dh = ch; dw = ch * imgRatio;
        dx = (cw - dw) / 2; dy = 0;
      } else {
        dw = cw; dh = cw / imgRatio;
        dx = 0; dy = (ch - dh) / 2;
      }
      this.ctx.fillStyle = "#000";
      this.ctx.fillRect(0, 0, cw, ch);
      this.ctx.drawImage(img, dx, dy, dw, dh);
    }
  }

  /* ================================================================
     4. Hero scroll-driven text overlay
        Text appears LATE in scroll, layered over canvas.
        - meta row:   0.02 → 0.14   (early, short)
        - title L1:   0.50 → 0.68   (mid → late, mask-slide)
        - title L2:   0.58 → 0.76
        - subtitle:   0.72 → 0.88   (blur-in)
        - footer:     0.84 → 0.96
  ================================================================ */
  function updateHeroText(p) {
    const hero = document.getElementById("top");
    if (!hero) return;

    // meta row — two mask-up spans
    const metaSpans = hero.querySelectorAll(".hero-meta-row .mask-up > span");
    metaSpans.forEach((s, i) => {
      const start = 0.02 + i * 0.05;
      const end = start + 0.14;
      const t = easeOutExpo(mapRange(p, start, end));
      s.style.transform = `translate3d(0, ${(1 - t) * 110}%, 0)`;
    });

    // title lines — staggered mask-slide-up from below
    const titleLines = hero.querySelectorAll(".display .line-inner");
    titleLines.forEach((line, i) => {
      const start = 0.50 + i * 0.08;
      const end = start + 0.20;
      const t = easeOutExpo(mapRange(p, start, end));
      line.style.transform = `translate3d(0, ${(1 - t) * 115}%, 0)`;
    });

    // subtitle — blur-in
    const sub = hero.querySelector(".display-sub");
    if (sub) {
      const t = easeOutCubic(mapRange(p, 0.72, 0.88));
      sub.style.opacity = t;
      sub.style.filter = `blur(${(1 - t) * 14}px)`;
      sub.style.transform = `translate3d(0, ${(1 - t) * 16}px, 0)`;
    }

    // footer — mask-up spans
    const footerSpans = hero.querySelectorAll(".hero-footer .mask-up > span");
    footerSpans.forEach((s, i) => {
      const start = 0.84 + i * 0.04;
      const end = start + 0.12;
      const t = easeOutExpo(mapRange(p, start, end));
      s.style.transform = `translate3d(0, ${(1 - t) * 110}%, 0)`;
    });
  }

  /* ================================================================
     5. Motion scroll-driven text overlay
        Three text blocks cross-fade across scroll; each appears
        LATE in its window, layered on the canvas animation.
        Step 0 window: [0.05, 0.35]  peak around 0.22
        Step 1 window: [0.38, 0.65]  peak around 0.52
        Step 2 window: [0.70, 1.00]  peak around 0.88 (stays to end)
  ================================================================ */
  function fadeInOut(p, fadeInStart, fadeInEnd, fadeOutStart, fadeOutEnd) {
    if (p < fadeInStart || p >= fadeOutEnd) return 0;
    if (p < fadeInEnd)  return easeOutCubic(mapRange(p, fadeInStart, fadeInEnd));
    if (p < fadeOutStart) return 1;
    return 1 - mapRange(p, fadeOutStart, fadeOutEnd);
  }

  function updateMotionText(p) {
    const motion = document.getElementById("motion");
    if (!motion) return;
    const steps = motion.querySelectorAll(".scroll-video-text");

    // opacity windows for each step (fadeInStart, fadeInEnd, fadeOutStart, fadeOutEnd)
    const windows = [
      [0.05, 0.18, 0.32, 0.42],
      [0.40, 0.54, 0.62, 0.72],
      [0.72, 0.86, 1.05, 1.15], // last one stays visible through end
    ];

    steps.forEach((step, i) => {
      const w = windows[i] || windows[windows.length - 1];
      const op = fadeInOut(p, w[0], w[1], w[2], w[3]);
      step.style.opacity = op.toFixed(3);

      // drive each line's mask-slide from below, tied to fade-in range
      const lines = step.querySelectorAll(".line-inner");
      lines.forEach((line, j) => {
        const lineStart = w[0] + j * 0.025;
        const lineEnd   = w[1] + j * 0.025;
        const t = easeOutExpo(mapRange(p, lineStart, lineEnd));
        line.style.transform = `translate3d(0, ${(1 - t) * 115}%, 0)`;
      });
    });
  }

  /* ================================================================
     6. Instantiate scroll sequences
  ================================================================ */
  const heroSection = document.getElementById("top");
  const heroCanvas = document.getElementById("heroCanvas");
  if (heroSection && heroCanvas && !prefersReduced) {
    const hero = new ScrollSequence({
      canvas: heroCanvas,
      section: heroSection,
      framesPath: "frames/hero",
      frameCount: 169,
      onProgress: updateHeroText,
    });
    hero.init();
  } else if (heroSection) {
    // reduced motion — reveal hero text statically
    heroSection.querySelectorAll(".line-inner, .mask-up > span").forEach((el) => {
      el.style.transform = "none";
    });
    const sub = heroSection.querySelector(".display-sub");
    if (sub) { sub.style.opacity = 1; sub.style.filter = "none"; sub.style.transform = "none"; }
  }

  const motionSection = document.getElementById("motion");
  const motionCanvas = document.getElementById("motionCanvas");
  if (motionSection && motionCanvas && !prefersReduced) {
    const motion = new ScrollSequence({
      canvas: motionCanvas,
      section: motionSection,
      framesPath: "frames/motion",
      frameCount: 121,
      onProgress: updateMotionText,
    });
    motion.init();
  } else if (motionSection) {
    // reduced motion — show first step statically
    const steps = motionSection.querySelectorAll(".scroll-video-text");
    if (steps[0]) {
      steps[0].style.opacity = 1;
      steps[0].querySelectorAll(".line-inner").forEach((el) => (el.style.transform = "none"));
    }
  }

  /* ================================================================
     7. Ambient videos — autoplay only when visible (conserves GPU)
  ================================================================ */
  const videos = document.querySelectorAll("video[data-autoplay]");
  if ("IntersectionObserver" in window) {
    const vio = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const v = entry.target;
          if (entry.isIntersecting) {
            const p = v.play();
            if (p && typeof p.catch === "function") p.catch(() => {});
          } else {
            v.pause();
          }
        });
      },
      { threshold: 0.2 }
    );
    videos.forEach((v) => vio.observe(v));
  }

  /* ================================================================
     8. Chapter indicator + bottom progress bar
  ================================================================ */
  const indexEl = document.querySelector(".deck-index-current");
  const progressBar = document.querySelector(".deck-progress-bar");
  const chapterSections = document.querySelectorAll("[data-chapter]");

  const onPageScroll = () => {
    const doc = document.documentElement;
    const total = doc.scrollHeight - window.innerHeight;
    const scrolled = window.scrollY || doc.scrollTop;
    const pct = total > 0 ? (scrolled / total) * 100 : 0;
    if (progressBar) progressBar.style.width = pct.toFixed(2) + "%";

    const mid = window.innerHeight * 0.45;
    let current = chapterSections[0];
    chapterSections.forEach((s) => {
      const r = s.getBoundingClientRect();
      if (r.top <= mid) current = s;
    });
    if (current && indexEl) {
      const num = current.getAttribute("data-chapter");
      if (indexEl.textContent !== num) indexEl.textContent = num;
    }
  };

  let pTicking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (pTicking) return;
      pTicking = true;
      requestAnimationFrame(() => {
        pTicking = false;
        onPageScroll();
      });
    },
    { passive: true }
  );
  window.addEventListener("resize", onPageScroll);
  onPageScroll();
})();
