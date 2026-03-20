import { twMerge } from "tailwind-merge";

export function FormContainer(props: { children: React.ReactNode; className?: string }) {
  return <div className={twMerge("max-w-125 m-auto my-10 px-5", props.className)}>{props.children}</div>;
}
