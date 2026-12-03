"use client";
import { useState, type MouseEvent } from "react";
import { plannerPath } from "@/lib/planner-path";

import { CalendarDays, ListChecks, Menu, Images, ChartNoAxesCombined, Crown, Medal, Watch } from "lucide-react";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";

type DashboardScreen = "goals" | "calendar" | "activity" | "analysis";

export default function SiteMenu({ current, demo = false, onNavigate, onManage, manageLabel = "방장 관리" }: { demo?: boolean; manageLabel?: string; onManage?: () => void; onNavigate?: (screen: DashboardScreen) => void; current: DashboardScreen | "achievements" }) {
  const [open, setOpen] = useState(false);
  function navigate(event: MouseEvent<HTMLAnchorElement>, screen: DashboardScreen) {
    if (!onNavigate || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setOpen(false);
    onNavigate(screen);
  }
  return <DropdownMenu open={open} onOpenChange={setOpen}>
    <DropdownMenuTrigger asChild><button type="button" className="site-menu-trigger" aria-label="페이지 선택 메뉴"><Menu size={23}/><span>메뉴</span></button></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="site-menu-content">
      <DropdownMenuItem asChild><a href={plannerPath("/", demo)} onClick={event => navigate(event, "goals")} aria-current={current === "goals" ? "page" : undefined}><ListChecks size={17}/>목표 현황</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={plannerPath("/calendar", demo)} onClick={event => navigate(event, "calendar")} aria-current={current === "calendar" ? "page" : undefined}><CalendarDays size={17}/>사람별 기록 달력</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={plannerPath("/activity", demo)} onClick={event => navigate(event, "activity")} aria-current={current === "activity" ? "page" : undefined}><Images size={17}/>모임 활동</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={plannerPath("/analysis", demo)} onClick={event => navigate(event, "analysis")} aria-current={current === "analysis" ? "page" : undefined}><ChartNoAxesCombined size={17}/>기록 분석</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={plannerPath("/achievements", demo)} aria-current={current === "achievements" ? "page" : undefined}><Medal size={17}/>업적</a></DropdownMenuItem>
      <DropdownMenuItem asChild><a href={plannerPath("/watch-link", demo)}><Watch size={17}/>기기 데이터 연동</a></DropdownMenuItem>
      {!demo && onManage && <DropdownMenuItem onSelect={onManage}><Crown size={17}/>{manageLabel}</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>;
}

