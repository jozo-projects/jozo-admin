import { Button } from "@/components/ui/button";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import dayjs from "@/lib/dayjs";
import { cn } from "@/lib/utils";
import { Calendar, RotateCcw, Search } from "lucide-react";
import { format } from "date-fns";
import { vi } from "date-fns/locale";
import { useState } from "react";
import type { ShiftCountView } from "../types";
import { getFnbBusinessDate } from "../utils";

interface ShiftCountFiltersProps {
  date: string;
  search: string;
  shiftView: ShiftCountView;
  dateChangeDisabled?: boolean;
  onShiftViewChange: (view: ShiftCountView) => void;
  onDateChange: (date: string) => void;
  onSearchChange: (search: string) => void;
}

const views = [
  ["1", "Ca 1", "Ca 1 (09:00–14:00)"],
  ["2", "Ca 2", "Ca 2 (14:00–19:00)"],
  ["3", "Ca 3", "Ca 3 (19:00–01:00)"],
  ["day", "Nhập thêm", "Nhập thêm / ghi chú"],
  ["all", "Cả ngày", "Xem cả ngày"],
] as const;

const ShiftCountFilters = ({
  date,
  search,
  shiftView,
  dateChangeDisabled,
  onShiftViewChange,
  onDateChange,
  onSearchChange,
}: ShiftCountFiltersProps) => {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const selectedDate = date ? dayjs(date, "YYYY-MM-DD").toDate() : undefined;
  const businessDateToday = getFnbBusinessDate();

  return (
    <div className="grid min-w-0 gap-1.5 lg:flex lg:flex-wrap lg:items-center">
      <div
        className="grid min-w-0 grid-cols-[repeat(3,minmax(0,1fr))_minmax(0,1.55fr)_minmax(0,1.3fr)] gap-1 lg:w-auto lg:min-w-[300px]"
        role="group"
        aria-label="Chọn ca kiểm kê"
      >
        {views.map(([value, label, description]) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={shiftView === value ? "default" : "outline"}
            aria-pressed={shiftView === value}
            aria-label={description}
            title={description}
            className="h-10 min-w-0 gap-0 px-1 text-xs sm:px-2"
            onClick={() => onShiftViewChange(value)}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="flex min-w-0 items-center gap-1.5 lg:flex-1">
        <Popover open={calendarOpen && !dateChangeDisabled} onOpenChange={setCalendarOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              disabled={dateChangeDisabled}
              aria-label="Ngày kiểm kê"
              className={cn(
                "h-10 shrink-0 justify-start gap-1 px-2 text-xs font-normal sm:text-sm",
                !selectedDate && "text-muted-foreground",
              )}
            >
              <Calendar className="size-4 shrink-0" />
              {selectedDate
                ? format(selectedDate, "dd/MM/yyyy", { locale: vi })
                : "Chọn ngày"}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <CalendarComponent
              mode="single"
              selected={selectedDate}
              onSelect={(nextDate) => {
                if (nextDate && !dateChangeDisabled) {
                  onDateChange(dayjs(nextDate).format("YYYY-MM-DD"));
                  setCalendarOpen(false);
                }
              }}
              initialFocus
            />
          </PopoverContent>
        </Popover>

        {date !== businessDateToday && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-9 shrink-0"
            disabled={dateChangeDisabled}
            title="Về ngày hiện tại"
            aria-label="Về ngày hiện tại"
            onClick={() => {
              setCalendarOpen(false);
              onDateChange(businessDateToday);
            }}
          >
            <RotateCcw className="size-4" />
          </Button>
        )}

        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-2 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            aria-label="Tìm món"
            placeholder="Tìm món..."
            className="h-10 min-w-0 pl-8 pr-2"
          />
        </div>
      </div>
    </div>
  );
};

export default ShiftCountFilters;
