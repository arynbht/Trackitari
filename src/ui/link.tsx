import type { ComponentProps } from "react";

/** A link to a page of the app, such as "/clients". */
export function Link({ href, ...props }: Omit<ComponentProps<"a">, "href"> & { href: string }) {
  return <a href={`#${href}`} {...props} />;
}
