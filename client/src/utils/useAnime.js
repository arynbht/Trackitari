import { useEffect } from 'react';
import { animate, stagger } from 'animejs';

/**
 * Custom React hook for smooth fade-in reveal with Anime.js v4
 */
export function useAnimeFadeIn(ref, deps = []) {
  useEffect(() => {
    if (!ref.current) return;
    animate(ref.current, {
      translateY: [16, 0],
      opacity: [0, 1],
      ease: 'outCubic',
      duration: 550,
    });
  }, deps);
}

/**
 * Custom React hook for staggered child element entrance with Anime.js v4
 */
export function useAnimeStagger(containerRef, selector = '> *', deps = []) {
  useEffect(() => {
    if (!containerRef.current) return;
    const elements = containerRef.current.querySelectorAll(selector);
    if (!elements.length) return;

    animate(elements, {
      translateY: [20, 0],
      opacity: [0, 1],
      delay: stagger(60, { start: 40 }),
      ease: 'outQuad',
      duration: 500,
    });
  }, deps);
}

/**
 * Helper to trigger Anime.js spring scale press effect on buttons
 */
export function animatePress(target) {
  if (!target) return;
  animate(target, {
    scale: [0.95, 1],
    duration: 250,
    ease: 'outElastic(1, .5)',
  });
}

/**
 * Helper to trigger smooth scale-in reveal for modal overlays using Anime.js v4
 */
export function animateModalIn(target) {
  if (!target) return;
  animate(target, {
    scale: [0.94, 1],
    translateY: [12, 0],
    opacity: [0, 1],
    ease: 'outCubic',
    duration: 400,
  });
}

/**
 * Helper to animate numeric counters smoothly using Anime.js
 */
export function animateCounter(element, targetValue, format = 'raw') {
  if (!element || targetValue === undefined || targetValue === null) return;
  const num = typeof targetValue === 'number' ? targetValue : parseFloat(String(targetValue).replace(/[^0-9.-]+/g, '')) || 0;
  const obj = { val: 0 };

  animate(obj, {
    val: num,
    duration: 900,
    ease: 'outExpo',
    onUpdate: () => {
      if (format === 'currency') {
        element.textContent = '$' + obj.val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      } else if (format === 'hours') {
        element.textContent = obj.val.toFixed(1) + 'h';
      } else if (format === 'integer') {
        element.textContent = Math.round(obj.val).toString();
      } else {
        element.textContent = targetValue;
      }
    },
  });
}

export { animate, stagger };
