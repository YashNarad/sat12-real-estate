import { Suspense } from "react";

import { PropertyExplorerLoading } from "@/components/properties/PropertyExplorerLoading";
import { PublishedPropertyExplorer } from "@/components/properties/PublishedPropertyExplorer";

export default function Home() {
  return (
    <Suspense fallback={<PropertyExplorerLoading />}>
      <PublishedPropertyExplorer />
    </Suspense>
  );
}
