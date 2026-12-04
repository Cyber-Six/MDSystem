import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { isTutorialTargetVisible } from './tutorial-dom';
import './tutorial.css';

const EDGE = 12;
const GAP = 16;
const CLIPPING = /auto|scroll|hidden|clip/;

function spotlightBounds(target) {
  if (!isTutorialTargetVisible(target)) return null;

  const rect = target.getBoundingClientRect();
  let left = Math.max(0, rect.left - 5);
  let right = Math.min(window.innerWidth, rect.right + 5);
  let top = Math.max(0, rect.top - 5);
  let bottom = Math.min(window.innerHeight, rect.bottom + 5);

  for (let parent = target.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipX = CLIPPING.test(style.overflowX);
    const clipY = CLIPPING.test(style.overflowY);
    if (!clipX && !clipY) continue;
    const bounds = parent.getBoundingClientRect();
    if (clipX) {
      left = Math.max(left, bounds.left + parent.clientLeft);
      right = Math.min(right, bounds.left + parent.clientLeft + parent.clientWidth);
    }
    if (clipY) {
      top = Math.max(top, bounds.top + parent.clientTop);
      bottom = Math.min(bottom, bounds.top + parent.clientTop + parent.clientHeight);
    }
  }

  return right > left && bottom > top ? { left, right, top, bottom } : null;
}

export default function TutorialOverlay({ step, index, count, onBack, onNext, onSkip, onSkipAll }) {
  const dialogRef = useRef(null);
  const cutoutRef = useRef(null);
  const cardRef = useRef(null);
  const headingRef = useRef(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const cutout = cutoutRef.current;
    const target = step.element;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (target) {
      const bounds = target.getBoundingClientRect();
      if (!spotlightBounds(target) || bounds.top < GAP || bounds.bottom > window.innerHeight - GAP) {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    }

    let frame;
    let previousRect;
    function measure() {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const cardWidth = card.offsetWidth;
      const cardHeight = card.offsetHeight;
      previousRect = target?.getBoundingClientRect();
      const bounds = spotlightBounds(target);
      const { left, right, top, bottom } = bounds ?? { left: 0, right: 0, top: 0, bottom: 0 };
      cutout.style.width = `${right - left}px`;
      cutout.style.height = `${bottom - top}px`;
      cutout.style.transform = `translate(${left}px, ${top}px)`;

      let x = (width - cardWidth) / 2;
      let y = (height - cardHeight) / 2;
      if (bounds) {
        x = (left + right - cardWidth) / 2;
        if (bottom + GAP + cardHeight + EDGE <= height) {
          y = bottom + GAP;
        } else if (top - GAP - cardHeight >= EDGE) {
          y = top - GAP - cardHeight;
        } else if (width >= 768 && right + GAP + cardWidth + EDGE <= width) {
          x = right + GAP;
          y = (top + bottom - cardHeight) / 2;
        } else if (width >= 768 && left - GAP - cardWidth >= EDGE) {
          x = left - GAP - cardWidth;
          y = (top + bottom - cardHeight) / 2;
        } else {
          y = top >= height - bottom ? EDGE : height - cardHeight - EDGE;
        }
      }
      x = Math.max(EDGE, Math.min(x, width - cardWidth - EDGE));
      y = Math.max(EDGE, Math.min(y, height - cardHeight - EDGE));
      card.style.transform = `translate(${x}px, ${y}px)`;
    }

    // A sibling loading above the target can move it without resizing it or scrolling.
    function trackPosition() {
      const rect = target.getBoundingClientRect();
      if (!previousRect || rect.x !== previousRect.x || rect.y !== previousRect.y) measure();
      frame = requestAnimationFrame(trackPosition);
    }

    measure();
    headingRef.current.focus({ preventScroll: true });
    const entrance = reduced ? null : card.animate?.([
      { opacity: 0, translate: '0 4px' },
      { opacity: 1, translate: '0 0' },
    ], { duration: 180, easing: 'ease-out' });
    if (target) frame = requestAnimationFrame(trackPosition);
    window.addEventListener('resize', measure);
    document.addEventListener('scroll', measure, true);
    document.addEventListener('transitionend', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    if (target) observer.observe(target);
    return () => {
      entrance?.cancel();
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      document.removeEventListener('scroll', measure, true);
      document.removeEventListener('transitionend', measure);
    };
  }, [step.element, step.id]);

  return createPortal(
    <dialog
      ref={dialogRef}
      data-tutorial-overlay
      className="staff-tutorial"
      aria-labelledby="staff-tutorial-title"
      aria-describedby="staff-tutorial-description"
      onCancel={(event) => { event.preventDefault(); onSkip(); }}
      onKeyDown={(event) => {
        // Keep keyboard shortcuts in the underlying workflow from firing during its tour.
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onSkip();
        }
      }}
    >
      <div ref={cutoutRef} className="staff-tutorial__cutout" aria-hidden="true" />
      <div ref={cardRef} className="staff-tutorial__card">
        <div className="staff-tutorial__count" aria-live="polite">Step {index + 1} of {count}</div>
        <h2 ref={headingRef} id="staff-tutorial-title" tabIndex={-1}>{step.title}</h2>
        <p id="staff-tutorial-description">{step.description}</p>
        <div className="staff-tutorial__actions">
          <button type="button" className="staff-tutorial__skip" onClick={onSkip}>Skip this walkthrough</button>
          <div className="staff-tutorial__navigation">
            {index > 0 && <button type="button" aria-label="Back" onClick={onBack}><ArrowLeft size={16} aria-hidden="true" /></button>}
            <button type="button" className="staff-tutorial__next" onClick={onNext}>
              {index + 1 === count ? 'Finish' : 'Next'}
              {index + 1 < count && <ArrowRight size={16} aria-hidden="true" />}
            </button>
          </div>
          <button type="button" className="staff-tutorial__skip staff-tutorial__skip-all" onClick={onSkipAll}>
            Skip all tutorials
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
