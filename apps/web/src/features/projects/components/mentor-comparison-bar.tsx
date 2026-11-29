import type { AvailableMentor } from "@trend/shared-types";
import { Scale, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n";

interface MentorComparisonBarProps {
  mentors: AvailableMentor[];
  onRemove: (id: string) => void;
  onClear: () => void;
  onCompare: () => void;
}

export function MentorComparisonBar({ mentors, onRemove, onClear, onCompare }: MentorComparisonBarProps) {
  const { language } = useI18n();
  const isVi = language === "vi";
  if (!mentors.length) return null;

  return (
    <section className="mentor-compare-bar" aria-label={isVi ? "So sánh ứng viên đã chọn" : "Selected candidates comparison"} data-no-i18n>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold text-foreground" role="status">
          {isVi ? `Đã chọn ${mentors.length}/3 giảng viên để so sánh` : `${mentors.length}/3 lecturers selected for comparison`}
        </p>
        <p className="text-xs leading-5 text-muted-foreground">
          {mentors.length < 2
            ? (isVi ? "Chọn thêm 1 giảng viên để xem bảng đối chiếu chuyên môn, công trình và khả năng nhận hướng dẫn." : "Select one more lecturer to compare expertise, publications and mentoring availability.")
            : (isVi ? "Xem song song chuyên môn, công trình và khả năng nhận hướng dẫn của các giảng viên đã chọn." : "View the selected lecturers' expertise, publications and mentoring availability side by side.")}
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {mentors.map(mentor => (
            <li key={mentor._id} className="flex min-w-0 max-w-full items-center gap-1 rounded-md border border-border bg-background pl-2 text-xs">
              <span className="min-w-0 break-words">{mentor.fullName}</span>
              <button
                type="button"
                className="shrink-0 rounded p-2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={isVi ? `Bỏ ${mentor.fullName} khỏi so sánh` : `Remove ${mentor.fullName} from comparison`}
                onClick={() => onRemove(mentor._id)}
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={onClear}>
          {isVi ? "Bỏ chọn tất cả" : "Clear selection"}
        </Button>
        <Button type="button" size="sm" disabled={mentors.length < 2} onClick={onCompare} className="mentor-primary-cta gap-1.5">
          <Scale className="h-4 w-4" aria-hidden="true" />
          {isVi ? "Xem bảng so sánh" : "View comparison"}
        </Button>
      </div>
    </section>
  );
}
