import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { AxiosError } from "axios";
import type { Paper } from "@trend/shared-types";
import { api } from "@/services/api-client";
import { confirmAction } from "@/services/confirmation";
import { useAuthStore } from "@/stores/auth-store";
import { useI18n } from "@/i18n";
import { getExternalPdfUrl } from "@/pages/papers/paper-pdf-panel";

export function getApiErrorMessage(error: unknown, fallback: string): string {
  const axiosError = error as AxiosError<{ error?: { message?: string } }>;
  return (
    axiosError.response?.data?.error?.message ||
    (error instanceof Error ? error.message : undefined) ||
    fallback
  );
}

/** PDF read / upload / review actions of the paper detail page, with their pending flags. */
export function usePaperPdfActions(paper: Paper | undefined, paperId: string | undefined, refetch: () => unknown) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const refreshCurrentUser = async () => {
    try {
      const response = await api.get("/auth/me");
      if (response.data.success) {
        useAuthStore.setState({ user: response.data.data.user });
        queryClient.setQueryData(["current-user"], response.data.data);
      }
    } catch {
      void queryClient.invalidateQueries({ queryKey: ["current-user"] });
    }
  };

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (uploading) return;
    if (!file) return;
    if (file.type !== "application/pdf") {
      toast.error(t("Only PDF files are allowed"));
      return;
    }
    setUploading(true);
    toast.loading(t("Uploading PDF..."), { id: "pdf-upload" });
    try {
      const formData = new FormData();
      formData.append("pdf", file);
      const response = await api.post(`/papers/${paperId}/upload-pdf`, formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      queryClient.setQueryData(["paper", paperId], response.data.data);
      void queryClient.invalidateQueries({ queryKey: ["papers"] });
      toast.success(t("PDF uploaded and this paper was rescored."), { id: "pdf-upload" });
    } catch (error) {
      console.error(error);
      toast.error(getApiErrorMessage(error, t("Failed to upload PDF")), { id: "pdf-upload" });
    } finally {
      setUploading(false);
    }
  };

  const read = async () => {
    const externalPdfUrl = paper ? getExternalPdfUrl(paper) : undefined;
    if (externalPdfUrl) {
      window.open(externalPdfUrl, "_blank", "noopener,noreferrer");
      toast.success(t("Opening Open Access PDF..."));
      return;
    }

    const pdfWindow = window.open("about:blank", "_blank");
    if (!pdfWindow) {
      toast.error(t("Allow pop-ups for LumiGap before opening this PDF."));
      return;
    }
    pdfWindow.opener = null;
    setDownloading(true);
    try {
      const res = await api.get(`/papers/${paperId}/pdf-url`);
      const { downloadUrl, cost } = res.data.data;
      pdfWindow.location.replace(downloadUrl);
      if (cost > 0) {
        toast.success(t("Downloaded PDF. Deducted {{cost}} points.", { cost }));
        await refreshCurrentUser();
      } else {
        toast.success(t("Downloading PDF..."));
      }
    } catch (error) {
      pdfWindow.close();
      console.error(error);
      toast.error(getApiErrorMessage(error, t("Failed to load PDF")));
    } finally {
      setDownloading(false);
    }
  };

  const accept = async () => {
    if (!(await confirmAction({ kind: "approve", description: "Are you sure you want to approve this PDF?" }))) return;
    setAccepting(true);
    try {
      await api.patch(`/papers/${paperId}/accept-pdf`);
      toast.success(t("PDF accepted and sent to administrators for final review."));
      refetch();
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("Failed to approve PDF")));
    } finally {
      setAccepting(false);
    }
  };

  const reject = async () => {
    if (!(await confirmAction({ kind: "reject", description: "Are you sure you want to reject this PDF? The file will be deleted and the uploader will lose points." }))) return;
    setRejecting(true);
    try {
      await api.patch(`/papers/${paperId}/reject-pdf`);
      toast.success(t("PDF rejected and deleted."));
      refetch();
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("Failed to reject PDF")));
    } finally {
      setRejecting(false);
    }
  };

  const remove = async () => {
    if (!(await confirmAction({ kind: "delete", description: "Are you sure you want to delete this PDF? This is an admin action." }))) return;
    setDeleting(true);
    try {
      await api.delete(`/papers/${paperId}/pdf`);
      toast.success(t("PDF deleted successfully."));
      refetch();
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("Failed to delete PDF")));
    } finally {
      setDeleting(false);
    }
  };

  return { uploading, downloading, accepting, rejecting, deleting, upload, read, accept, reject, remove, refreshCurrentUser };
}

export type PaperPdfActions = ReturnType<typeof usePaperPdfActions>;
