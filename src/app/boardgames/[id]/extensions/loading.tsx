import { TAB_SKELETONS, TabSkeleton } from "../_components/TabSkeleton";

/** The extensions tab: a row of them, then the panel of the open one. */
export default function Loading() {
  return <TabSkeleton {...TAB_SKELETONS.extensions} />;
}
