"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { PageLoader } from "@/components/ui/PageLoader";

type Row = { employee_code: string; punches: number; first_punch: string; last_punch: string };
type Emp = { id: number; first_name: string; last_name: string; employee_code: string | null };

export default function BiometricUnmatchedPage() {
  const { user } = useAuthStore();
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [emps, setEmps] = useState<Emp[]>([]);
  const [pick, setPick] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    try {
      const [r, e] = await Promise.all([
        api.get("/biometric-unmatched"),
        api.get("/employees", { params: { per_page: "all", status: "Active" } }),
      ]);
      setRows(r.data.data);
      setEmps(e.data.data);
    } catch {
      setMsg("Failed to load.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user && user.role !== "Super Admin") {
      router.push("/dashboard");
      return;
    }
    if (user) load();
  }, [user]);

  const link = async (code: string) => {
    const emp = emps.find((x) => String(x.id) === pick[code]);
    if (!emp) return;
    const name = `${emp.first_name} ${emp.last_name}`;
    if (!window.confirm(`Set ${name}'s employee code to ${code}? Their current code (${emp.employee_code || "none"}) will be replaced.`)) return;
    try {
      await api.put(`/employees/${emp.id}`, { employee_code: code });
      setMsg(`Linked ${code} to ${name}.`);
      await load();
    } catch (e: any) {
      setMsg(e?.response?.data?.message || "Failed to link.");
    }
  };

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Unmatched eSSL Codes</h1>
        <p className="text-sm text-slate-500">
          Codes that punched on the eSSL machine but match no portal employee. Link a code to an existing employee, or{" "}
          <Link href="/employees/create" className="text-blue-600 underline">create the employee</Link> using the same code.
        </p>
      </div>
      {msg && <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm">{msg}</div>}
      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left">
            <tr>
              <th className="p-3">Code</th><th className="p-3">Punches</th><th className="p-3">First</th>
              <th className="p-3">Last</th><th className="p-3">Link to employee</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-slate-500">No unmatched codes.</td></tr>}
            {rows.map((r) => (
              <tr key={r.employee_code} className="border-t">
                <td className="p-3 font-semibold">{r.employee_code}</td>
                <td className="p-3">{r.punches}</td>
                <td className="p-3">{r.first_punch}</td>
                <td className="p-3">{r.last_punch}</td>
                <td className="p-3">
                  <div className="flex gap-2">
                    <select
                      aria-label={`Employee for code ${r.employee_code}`}
                      className="rounded-lg border border-slate-200 px-2 py-1"
                      value={pick[r.employee_code] || ""}
                      onChange={(e) => setPick({ ...pick, [r.employee_code]: e.target.value })}
                    >
                      <option value="">Select employee…</option>
                      {emps.map((x) => (
                        <option key={x.id} value={x.id}>{x.first_name} {x.last_name} ({x.employee_code || "no code"})</option>
                      ))}
                    </select>
                    <button
                      disabled={!pick[r.employee_code]}
                      onClick={() => link(r.employee_code)}
                      className="rounded-lg bg-blue-600 px-3 py-1 text-white disabled:opacity-40"
                    >
                      Link
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
