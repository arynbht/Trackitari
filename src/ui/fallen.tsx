import { Component, type ReactNode } from "react";
import { report } from "@/data/refusal";
import { Button } from "./button";
import { PageTop } from "./page-top";

type Props = {
  /** Another page starts afresh. */
  page: string;
  children: ReactNode;
};
type State = { fell: boolean; page: string };

/** Keeps a page that couldn't be drawn from taking the whole window with it. */
export class Fallen extends Component<Props, State> {
  override state: State = { fell: false, page: this.props.page };

  static getDerivedStateFromError = (): Partial<State> => ({ fell: true });

  static getDerivedStateFromProps = ({ page }: Props, state: State): State | null =>
    page === state.page ? null : { fell: false, page };

  override componentDidCatch(error: Error): void {
    report(error);
  }

  override render(): ReactNode {
    if (!this.state.fell) return this.props.children;
    return (
      <main>
        <PageTop here="" title="This page couldn’t be shown." attention="Nothing you saved is lost." />
        <p role="alert">Go to another page, or try this one again.</p>
        <Button onClick={() => this.setState({ fell: false })}>Try again</Button>
      </main>
    );
  }
}
