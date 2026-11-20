"use client";

import { CalendarDays, ListChecks, Menu, Images, ChartNoAxesCombined, Crown, Medal, Watch } from "lucide-react";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";

export default function SiteMenu({ current, onNavigate, onManage, manageLabel = "방장 관리" }: { manageLabel?: string; onManage?: () => void; onNavigate?: (screen: "goals" | "calendar" | "activity" | "analysis") => void; current: "goals" | "calendar" | "activity" | "analysis" | "achievements" }) {
  return <DropdownMenu>
    <DropdownMenuTrigger asChild><button type="button" className="site-menu-trigger" aria-label="페이지 선택 메뉴"><Menu size={23}/><span>메뉴</span></button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="site-menu-content">
      <DropdownMenuItem asChild><a href="/" onClick={e => { if (onNavigate && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) { e.preventDefault(); onNavigate("goals"); } }} aria-current={current === "goals" ? "page" : undefined}><ListChecks size={17}/>목표 현황</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href="/calendar" onClick={e => { if (onNavigate && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) { e.preventDefault(); onNavigate("calendar"); } }} aria-current={current === "calendar" ? "page" : undefined}><CalendarDays size={17}/>사람별 기록 달력</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href="/activity" onClick={e => { if (onNavigate && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) { e.preventDefault(); onNavigate("activity"); } }} aria-current={current === "activity" ? "page" : undefined}><Images size={17}/>모임 활동</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href="/analysis" onClick={e => { if (onNavigate && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) { e.preventDefault(); onNavigate("analysis"); } }} aria-current={current === "analysis" ? "page" : undefined}><ChartNoAxesCombined size={17}/>기록 분석</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href="/achievements" aria-current={current === "achievements" ? "page" : undefined}><Medal size={17}/>업적</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href="/watch-link"><Watch size={17}/>기기 데이터 연동</a></DropdownMenuItem>
      {onManage && <DropdownMenuItem onSelect={onManage}><Crown size={17}/>{manageLabel}</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>;
}

