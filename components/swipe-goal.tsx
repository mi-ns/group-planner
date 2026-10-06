"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { MoreHorizontal, Pencil, Trash2 } from "lucide-react";

type Gesture = { x: number; y: number; start: number; axis: "" | "x" | "y"; lastX: number; lastTime: number; velocity: number };
function settlePosition(current: Gesture, offset: number) {
  const velocity = performance.now() - current.lastTime < 90 ? current.velocity : 0;
  return velocity < -.35 ? -132 : velocity > .35 ? 0 : offset < -55 ? -132 : 0;
}

export default function SwipeGoal({ name, children, onEdit, onDelete, disabled, hideToggle = false }: { name: string; children: ReactNode; onEdit: () => void; onDelete: () => void; disabled?: boolean; hideToggle?: boolean }) {
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const revealed = Math.max(0, -offset);
  const isRevealed = revealed > 1;
  const gesture = useRef<Gesture | null>(null);
  const touch = useRef<(Gesture & { id: number }) | null>(null);
  const moved = useRef(false);
  const position = useRef(0);
  function setPosition(value: number) { position.current = value; setOffset(value); }
  useEffect(() => {
    if (!isRevealed) return;
    function closeOutside(event: Event) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) {
        position.current = 0;
        setOffset(0);
      }
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") { position.current = 0; setOffset(0); }
    }
    document.addEventListener("pointerdown", closeOutside, true);
    document.addEventListener("focusin", closeOutside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside, true);
      document.removeEventListener("focusin", closeOutside);
      document.removeEventListener("keydown", escape);
    };
  }, [isRevealed]);
  useEffect(() => {
    const node = content.current;
    if (!node) return;
    function start(event: TouchEvent) {
      if (disabled || event.touches.length !== 1) return;
      const point = event.touches[0];
      touch.current = { id: point.identifier, x: point.clientX, y: point.clientY, start: position.current, axis: "", lastX: point.clientX, lastTime: performance.now(), velocity: 0 };
      moved.current = false;
    }
    function move(event: TouchEvent) {
      const current = touch.current;
      if (!current || event.touches.length !== 1) return;
      const point = event.touches[0];
      if (point.identifier !== current.id) return;
      const dx = point.clientX - current.x, dy = point.clientY - current.y;
      if (!current.axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 7) return;
        current.axis = Math.abs(dx) > Math.abs(dy) * 1.05 ? "x" : "y";
        if (current.axis === "x") { setDragging(true); moved.current = true; }
      }
      if (current.axis !== "x") return;
      event.preventDefault();
      const now = performance.now();
      current.velocity = (point.clientX - current.lastX) / Math.max(1, now - current.lastTime);
      current.lastX = point.clientX;
      current.lastTime = now;
      const next = current.start + dx;
      setPosition(next < -132 ? -132 + Math.max(-12, (next + 132) * .12) : Math.min(0, next));
    }
    function finish(event: TouchEvent) {
      const current = touch.current;
      if (!current || !Array.from(event.changedTouches).some(point => point.identifier === current.id)) return;
      if (current.axis === "x") setPosition(settlePosition(current, position.current));
      touch.current = null;
      setDragging(false);
    }
    function cancelTouch() {
      if (touch.current) setPosition(touch.current.start);
      touch.current = null;
      setDragging(false);
    }
    node.addEventListener("touchstart", start, { passive: true });
    node.addEventListener("touchmove", move, { passive: false });
    node.addEventListener("touchend", finish);
    node.addEventListener("touchcancel", cancelTouch);
    return () => {
      node.removeEventListener("touchstart", start);
      node.removeEventListener("touchmove", move);
      node.removeEventListener("touchend", finish);
      node.removeEventListener("touchcancel", cancelTouch);
    };
  }, [disabled]);
  function end() {
    const current = gesture.current;
    if (current?.axis === "x") setPosition(settlePosition(current, position.current));
    gesture.current = null;
    setDragging(false);
  }
  function cancel() {
    if (gesture.current) setPosition(gesture.current.start);
    gesture.current = null;
    setDragging(false);
  }
  return <div className="swipe-goal" ref={root}>
    <div className="swipe-goal-actions" aria-hidden={!isRevealed} style={{ width: revealed, transition: dragging ? "none" : undefined }}>
      <button type="button" tabIndex={isRevealed ? 0 : -1} disabled={disabled || !isRevealed} onClick={() => { setPosition(0); onEdit(); }} aria-label={`${name} 편집`}><span className="swipe-action-label" style={{ opacity: Math.min(1, revealed / 80) }}><Pencil size={19}/>편집</span></button>
      <button type="button" tabIndex={isRevealed ? 0 : -1} disabled={disabled || !isRevealed} onClick={() => { setPosition(0); onDelete(); }} aria-label={`${name} 휴지통으로 이동`}><span className="swipe-action-label" style={{ opacity: Math.min(1, revealed / 80) }}><Trash2 size={19}/>삭제</span></button>
    </div>
    <div ref={content} className="swipe-goal-content" tabIndex={disabled ? -1 : 0} role="group" aria-label={`${name} · 왼쪽으로 밀어 편집·삭제, 키보드 Delete로 메뉴 열기`} onDragStart={event => event.preventDefault()} style={{ transform: `translateX(${offset}px)`, transition: dragging ? "none" : undefined }} onPointerDown={event => {
      if (disabled || event.pointerType === "touch" || event.button !== 0) return;
      gesture.current = { x: event.clientX, y: event.clientY, start: position.current, axis: "", lastX: event.clientX, lastTime: performance.now(), velocity: 0 };
      moved.current = false;
    }} onPointerMove={event => {
      if (event.pointerType === "touch") return;
      const current = gesture.current;
      if (!current) return;
      const dx = event.clientX - current.x, dy = event.clientY - current.y;
      if (!current.axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 10) return;
        current.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? "x" : "y";
        if (current.axis === "x") { event.currentTarget.setPointerCapture(event.pointerId); setDragging(true); moved.current = true; }
      }
      if (current.axis === "x") {
        const now = performance.now();
        current.velocity = (event.clientX - current.lastX) / Math.max(1, now - current.lastTime);
        current.lastX = event.clientX;
        current.lastTime = now;
        const next = current.start + dx;
        setPosition(next < -132 ? -132 + Math.max(-12, (next + 132) * .12) : Math.min(0, next));
      }
    }} onPointerUp={event => { if (event.pointerType !== "touch") end(); }} onPointerCancel={event => { if (event.pointerType !== "touch") cancel(); }} onLostPointerCapture={event => { if (event.pointerType !== "touch") cancel(); }} onClickCapture={event => {
      if (moved.current) { event.preventDefault(); event.stopPropagation(); moved.current = false; return; }
      if (position.current < 0 && !(event.target instanceof Element && event.target.closest(".swipe-goal-toggle"))) {
        setPosition(0); event.preventDefault(); event.stopPropagation();
      }
    }} onKeyDown={event => { if (event.key === "Escape") setPosition(0); if (event.key === "Delete" && !disabled) { event.preventDefault(); setPosition(-132); } }}>
      {children}
      {!hideToggle && <button type="button" className="swipe-goal-toggle" disabled={disabled} aria-label={`${name} 편집·삭제 메뉴`} aria-expanded={offset < 0} onClick={() => setPosition(offset < 0 ? 0 : -132)}><MoreHorizontal size={21}/></button>}
    </div>
  </div>;
}
