"use client";

export function ErrorMessage({ message }: { message: string | string[] | undefined }) {
  if (message === undefined) {
    return null;
  }
  if (typeof message === "string") {
    return <p className="mt-1 px-0.5 text-sm font-medium text-error">{message}</p>;
  }
  return message.map((msg) => {
    return (
      <p key={msg} className="mt-1 px-0.5 text-sm font-medium text-error">
        {msg}
      </p>
    );
  });
}
