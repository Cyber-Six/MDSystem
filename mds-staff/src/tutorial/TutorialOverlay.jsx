import React, { useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { isTutorialTargetVisible } from './tutorial-dom';
import './tutorial.css';

const EDGE = 12;
const GAP = 16;

export default function TutorialOverlay({ step, index, count, onBack, onNext, onSkip }) {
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
      if (bounds.top < GAP || bounds.bottom > window.innerHeight - GAP) {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      }
    }

    let frame;
    function measure() {
      const width = window.innerWidth;
      const height = window.innerHeight;
      const cardWidth = card.offsetWidth;
      const cardHeight = card.offsetHeight;
      const rect = isTutorialTargetVisible(target) ? target.getBoundingClientRect() : null;
      const top = rect ? Math.max(0, rect.top - 5) : 0;
      const bottom = rect ? Math.min(height, rect.bottom + 5) : 0;
      const left = rect ? Math.max(0, rect.left - 5) : 0;
      const right = rect ? Math.min(width, rect.right + 5) : 0;
      const visible = rect && bottom > top;
      cutout.style.width = `${visible ? right - left : 0}px`;
      cutout.style.height = `${visible ? bottom - top : 0}px`;
      cutout.style.transform = `translate(${left}px, ${visible ? top : 0}px)`;

      let x = (width - cardWidth) / 2;
      let y = (height - cardHeight) / 2;
      if (visible) {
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

    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    }

    measure();
    headingRef.current.focus({ preventScroll: true });
    if (!reduced && card.animate) {
      card.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
    }
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    document.addEventListener('transitionend', schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(card);
    if (target) observer.observe(target);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', schedule, true);
      document.removeEventListener('transitionend', schedule);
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
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
