import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { ScreeningPhase } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { screeningApi } from "../api/screening.api";
import { canLeaveWorkspace } from "./workspace-common";
import { ScreeningError, useScreeningCommand } from "./screening-common";

/** Explicit owner recovery; never rewrite legacy assignments or ballots in place. */
export function LegacyScreeningRepair({ projectId, paperId, phase, canManage }: {
  projectId: string; paperId: string; phase: ScreeningPhase; canManage: boolean;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const command = useScreeningCommand(projectId);
  return (
    <section
      aria-label="Rà soát vòng đánh giá cũ"
      className="space-y-3 rounded-lg border border-amber-300/80 bg-amber-50/70 p-4 text-sm dark:border-amber-800/80 dark:bg-amber-950/20"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
        <div className="space-y-1">
          <h4 className="font-semibold text-foreground">Vòng đánh giá cũ đã bị khóa</h4>
          <p role="status" className="text-xs leading-relaxed text-muted-foreground">
            Bài báo này đang ở vòng đánh giá của quy trình cũ nên không thể chấm tiếp tại đây. Vòng này chỉ được xem để giữ nguyên lịch sử cũ.
          </p>
        </div>
      </div>

      {canManage ? (
        <div className="space-y-2.5 border-t border-amber-300/60 pt-3 dark:border-amber-800/60">
          <p className="text-xs text-foreground/90">
            Mở vòng mới theo quy trình hiện tại để đưa bài báo trở lại <strong>Hàng đợi đánh giá</strong>.
          </p>
          <label className="flex cursor-pointer items-start gap-2 text-xs text-foreground">
            <input
              type="checkbox"
              className="mt-0.5 size-4 shrink-0 accent-primary"
              checked={confirmed}
              disabled={command.isPending}
              onChange={e => setConfirmed(e.target.checked)}
            />
            <span>Tôi xác nhận mở vòng đánh giá mới (vòng cũ vẫn được lưu trong lịch sử).</span>
          </label>
          <Button
            size="sm"
            disabled={!confirmed || command.isPending}
            onClick={async () => {
              if (!await canLeaveWorkspace()) return;
              await command.run({ paperId, phase, action: "legacy-reopen" }, clientKey => screeningApi.start(projectId, { paperIds: [paperId], phase, confirmRescreen: true, clientKey }));
            }}
          >
            {command.isPending ? "Đang mở vòng mới…" : "Mở vòng đánh giá mới"}
          </Button>
          <ScreeningError error={command.error} />
        </div>
      ) : (
        <p className="border-t border-amber-300/60 pt-2.5 text-xs text-muted-foreground dark:border-amber-800/60">
          Chủ dự án cần xác nhận mở vòng mới theo quy trình hiện tại để nhóm tiếp tục đánh giá bài này.
        </p>
      )}
    </section>
  );
}
