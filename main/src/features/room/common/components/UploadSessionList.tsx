"use client";
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { BasicButton } from "@/components/BasicButton";
import {
  cancelUploadSession,
  getUploadErrorMessage,
  getUploadSessions,
  retryUploadSession,
  type UploadSessionStatus,
} from "../utils/uploadSession";

const STATE_LABEL: Record<UploadSessionStatus["state"], string> = {
  uploading: "アップロード中",
  queued: "処理待ち",
  processing: "処理中",
  completed: "完了",
  failed: "失敗",
  cancelled: "キャンセル済み",
};

export function UploadSessionList({ roomId }: { roomId: string }) {
  const [pendingId, setPendingId] = useState<string>();
  const [actionError, setActionError] = useState<string>();
  const {
    data = [],
    error,
    mutate,
    isLoading,
  } = useSWR(["upload-sessions", roomId], () => getUploadSessions(roomId), {
    refreshInterval(latestData) {
      return latestData?.some((session) => ["uploading", "queued", "processing"].includes(session.state)) ? 2_000 : 15_000;
    },
  });

  const runAction = async (sessionId: string, action: (id: string) => Promise<void>) => {
    setPendingId(sessionId);
    setActionError(undefined);
    try {
      await action(sessionId);
      await mutate();
    } catch (error) {
      setActionError(await getUploadErrorMessage(error));
      await mutate();
    } finally {
      setPendingId(undefined);
    }
  };

  return (
    <section className="mt-10" aria-labelledby="upload-session-heading">
      <h2 id="upload-session-heading" className="mb-2 text-xl font-bold text-black-primary">
        最近の処理
      </h2>
      {isLoading ? <p>読み込み中...</p> : null}
      {error ? <p className="text-red-700">処理状況を取得できませんでした</p> : null}
      {actionError ? (
        <p role="alert" className="text-red-700">
          {actionError}
        </p>
      ) : null}
      {!isLoading && !error && data.length === 0 ? <p className="text-gray-600">処理履歴はありません</p> : null}
      <div className="flex flex-col gap-2">
        {data.map((session) => (
          <article key={session.id} className="rounded-md border border-border-gray bg-white p-3 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-bold text-black-primary">{session.title}</p>
                <p className="text-sm text-gray-600">
                  {session.operation === "create" ? "追加" : "更新"}・{session.mediaType === "video" ? "動画" : "画像"}
                </p>
              </div>
              <span className="shrink-0 text-sm font-bold text-primary">{STATE_LABEL[session.state]}</span>
            </div>
            <p className="mt-2 text-sm">{session.phase}</p>
            {["uploading", "queued", "processing"].includes(session.state) ? (
              <div className="mt-1 flex items-center gap-2">
                <progress className="grow" value={session.progress} max="100" />
                <span className="w-12 text-right text-sm tabular-nums">{session.progress}%</span>
              </div>
            ) : null}
            {session.error ? <p className="mt-1 text-sm text-red-700">{session.error.message}</p> : null}
            <div className="mt-2 flex justify-end gap-2">
              {session.retryable ? (
                <BasicButton type="button" disabled={!!pendingId} onClick={() => runAction(session.id, retryUploadSession)}>
                  再試行
                </BasicButton>
              ) : null}
              {session.state === "uploading" || session.state === "queued" || session.retryable ? (
                <BasicButton
                  type="button"
                  color="whiteRed"
                  disabled={!!pendingId}
                  onClick={() => runAction(session.id, cancelUploadSession)}
                >
                  {pendingId === session.id ? "処理中..." : "キャンセル"}
                </BasicButton>
              ) : null}
              {session.state === "completed" ? (
                <Link href={`/${roomId}/contents/${session.contentId}`}>
                  <BasicButton>コンテンツを開く</BasicButton>
                </Link>
              ) : null}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
