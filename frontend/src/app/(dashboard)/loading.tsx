import { CommonSpinner } from "@/components/ui/PageLoader";

/**
 * Shown the moment a menu link is clicked, while the next page's code and data arrive.
 * Without it Next keeps the old page on screen and the click looks like it did nothing.
 */
export default function DashboardLoading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <CommonSpinner size="md" />
    </div>
  );
}
