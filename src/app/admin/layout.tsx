import { AdminNav } from "./admin-nav";

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h1 className="page-title">Panel admina</h1>
        <AdminNav />
      </div>
      {children}
    </div>
  );
}
