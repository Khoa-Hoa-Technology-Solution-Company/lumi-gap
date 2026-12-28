import { useState } from "react";
import { Download } from "lucide-react";
import type { SaveManuscriptAttributionInput } from "@trend/shared-types";
import { Button } from "@/components/ui/button";
import { authorFieldIssue, visibleAuthorContacts, type EmailVisibility } from "../author-contacts";
import { titlePageLatex } from "../author-layout-proposal";
import { saveDownload } from "../manuscripts.api";
import { AuthorEmailVisibility } from "./author-contact-fields";

export function AttributionTitlePage({ vi, anonymous, authors, initialTitle }: {
  vi: boolean; anonymous: boolean; initialTitle?: string;
  authors: SaveManuscriptAttributionInput["proposedAuthors"];
}) {
  const [title, setTitle] = useState(initialTitle ?? "");
  const [visibility, setVisibility] = useState<EmailVisibility>("corresponding");
  const entries = visibleAuthorContacts(authors.map(author => ({
    name: author.displayName ?? "", affiliation: author.affiliation, email: author.email,
    corresponding: author.corresponding,
  })), visibility);
  const invalid = entries.some(entry => authorFieldIssue(entry));
  const content = invalid ? "" : titlePageLatex(title, entries);

  return <details className="min-w-0 text-sm">
    <summary className="cursor-pointer py-1 text-sm font-medium">
      {vi ? "Trang tiêu đề riêng (tùy chọn)" : "Separate title page (optional)"}
    </summary>
    <div className="mt-1 space-y-3 rounded-md bg-muted/50 p-3">
      {!authors.length ? <p className="text-xs leading-relaxed text-muted-foreground">
        {vi ? "Chọn tác giả bên dưới để tạo trang tiêu đề theo đúng thứ tự đã khai báo." : "Choose authors below to create a title page in the declared order."}
      </p> : <>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {vi ? "Tệp này dùng danh sách tác giả bên dưới và không thay đổi bản thảo." : "This file uses the authors below and leaves the manuscript unchanged."}
          {anonymous && <strong className="text-foreground">{vi ? " Không gửi kèm tệp có tên tác giả cho người phản biện." : " Do not share this identifying file with reviewers."}</strong>}
        </p>
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
          <label className="block min-w-0 text-xs font-medium">
            {vi ? "Tên bài" : "Paper title"}
            <input className="mt-1 block h-9 w-full min-w-0 rounded-md border bg-background px-2.5 text-sm font-normal"
              value={title} onChange={event => setTitle(event.target.value)} />
          </label>
          <AuthorEmailVisibility vi={vi} value={visibility} onChange={setVisibility}
            label={vi ? "Email trên trang tiêu đề" : "Emails on title page"} />
        </div>
        {content ? <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-words rounded-md border bg-background p-3 text-xs">{content}</pre>
          : <p role="status" className="text-xs text-muted-foreground">{invalid
            ? (vi ? "Kiểm tra tên và email trong danh sách tác giả." : "Check names and emails in the author list.")
            : (vi ? "Nhập tên bài để xem trước." : "Enter the paper title to preview.")}</p>}
        <Button type="button" size="sm" variant="outline" disabled={!content} onClick={() =>
          saveDownload(new Blob([content], { type: "text/plain;charset=utf-8" }), "title-page.tex")}>
          <Download aria-hidden />{vi ? "Tải trang tiêu đề (.tex)" : "Download title page (.tex)"}
        </Button>
      </>}
    </div>
  </details>;
}
