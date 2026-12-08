import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { api } from "@/services/api-client";
import { Button } from "@/components/ui/button";
import { githubConnectionApi } from "@/features/manuscripts/github-connection.api";
import { WorkspaceError } from "./workspace-common";

export function OutputGithubReference({ projectId, vi, select }: {
  projectId: string; vi: boolean; select: (url: string) => void;
}) {
  const tr = (v: string, en: string) => vi ? v : en;
  const userId = useAuthStore(state => state.user?.id);
  const [page, setPage] = useState(1);
  const [repository, setRepository] = useState("");
  const [branch, setBranch] = useState("");
  const repositories = useQuery({
    queryKey: ["outcome-github-repositories", userId, page], enabled: Boolean(userId), retry: false,
    queryFn: ({ signal }) => githubConnectionApi.repositories(userId!, page, signal),
  });
  async function github<T>(path: string, signal: AbortSignal) {
    const { data } = await api.post<{ data: T }>("/integrations/github/repository", { projectId, repository, method: "GET", path }, { expectedUserId: userId, signal });
    return data.data;
  }
  const refs = useQuery({
    queryKey: ["outcome-github-refs", userId, projectId, repository], enabled: Boolean(userId && repository), retry: false,
    queryFn: async ({ signal }) => {
      const [branches, releases] = await Promise.all([
        github<{ name: string }[]>("/branches?per_page=100", signal),
        github<{ tag_name: string }[]>("/releases?per_page=30", signal),
      ]);
      return { branches, releases };
    },
  });
  const commits = useQuery({
    queryKey: ["outcome-github-commits", userId, projectId, repository, branch], enabled: Boolean(userId && repository && branch), retry: false,
    queryFn: ({ signal }) => github<{ sha: string; commit: { message: string } }[]>(`/commits?sha=${encodeURIComponent(branch)}&per_page=5`, signal),
  });
  const url = `https://github.com/${repository}`;

  return <div className="space-y-2">
    <p className="text-xs text-muted-foreground">{tr("Kho mã phục vụ nghiên cứu. Lưu liên kết riêng với đồng bộ LaTeX.", "Repository used for research implementation. This reference is separate from LaTeX sync.")}</p>
    {repositories.isError ? <p role="status" className="text-sm text-muted-foreground">{tr("Chưa đọc được kho GitHub từ kết nối hiện tại. Bạn vẫn có thể dán liên kết.", "Repositories are unavailable from the current connection. You can still paste a link.")}</p> :
      <label className="block text-sm">{tr("Kho GitHub", "GitHub repository")}
        <select className="project-form-select mt-1 w-full" value={repository} onChange={event => { setRepository(event.target.value); setBranch(""); if (event.target.value) select(`https://github.com/${event.target.value}`); }}>
          <option value="">{repositories.isPending ? tr("Đang tải kho GitHub…", "Loading repositories…") : tr("Chọn kho", "Choose a repository")}</option>
          {repositories.data?.repositories.map(repo => <option key={repo.fullName} value={repo.fullName}>{repo.fullName}</option>)}
        </select>
      </label>}
    {(page > 1 || repositories.data?.hasMore) && <div className="flex gap-2">
      <Button type="button" size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>{tr("Trang trước", "Previous")}</Button>
      <Button type="button" size="sm" variant="outline" disabled={!repositories.data?.hasMore} onClick={() => setPage(page + 1)}>{tr("Trang tiếp", "Next")}</Button>
    </div>}
    {refs.isError && repository && <WorkspaceError error={refs.error} retry={() => void refs.refetch()} />}
    {refs.data && <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-sm">{tr("Nhánh", "Branch")}
        <select className="project-form-select mt-1 w-full" value={branch} onChange={event => {
          const name = event.target.value;
          setBranch(name);
          select(name ? `${url}/tree/${name.split("/").map(encodeURIComponent).join("/")}` : url);
        }}>
          <option value="">{tr("Chọn nhánh", "Choose a branch")}</option>
          {refs.data.branches.map(item => <option key={item.name}>{item.name}</option>)}
        </select>
      </label>
      <label className="text-sm">{tr("Bản phát hành", "Release")}
        <select className="project-form-select mt-1 w-full" defaultValue="" key={repository} onChange={event => {
          if (event.target.value) select(`${url}/releases/tag/${encodeURIComponent(event.target.value)}`);
        }}>
          <option value="">{tr("Chọn bản phát hành", "Choose a release")}</option>
          {refs.data.releases.map(item => <option key={item.tag_name}>{item.tag_name}</option>)}
        </select>
      </label>
    </div>}
    {commits.isError && branch && <WorkspaceError error={commits.error} retry={() => void commits.refetch()} />}
    {commits.data && <label className="block text-sm">{tr("Commit trên nhánh", "Commit on branch")}
      <select className="project-form-select mt-1 w-full" key={branch} defaultValue="" onChange={event => {
        if (event.target.value) select(`${url}/commit/${event.target.value}`);
      }}>
        <option value="">{tr("Chọn commit", "Choose a commit")}</option>
        {commits.data.map(item => <option key={item.sha} value={item.sha}>{item.sha.slice(0, 7)} · {item.commit.message.split("\n")[0]}</option>)}
      </select>
    </label>}
  </div>;
}
