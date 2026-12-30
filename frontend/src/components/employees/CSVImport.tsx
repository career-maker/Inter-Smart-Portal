"use client";

import { useEffect, useRef, useState } from "react";
import { Upload, Download, AlertCircle } from "lucide-react";
import { CheckCircle3D, Download3D } from "@/components/ui/icons3d";
import { Button } from "@/components/ui/button";
import api from "@/services/api";

export function CSVImport() {
  const input = useRef<HTMLInputElement>(null);
  const outcome = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDownloadSample = async () => {
    try {
      const response = await api.get("/employees/import/sample", {
        responseType: "blob"
      });
      const url = window.URL.createObjectURL(response.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = "employee-sample.csv";
      a.click();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      alert("Failed to download sample CSV");
    }
  };

  const upload = async (file?: File) => {
    if (!file || loading) return;
    setResults(null);
    setError(null);
    if (!/\.(csv|txt)$/i.test(file.name)) {
      setError('Please upload a CSV file. In Excel, use Save As and choose "CSV UTF-8".');
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await api.post("/employees/import/csv", formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      setResults(response.data.results);
    } catch (err: any) {
      const status = err.response?.status;
      setError(status && status < 500
        ? err.response.data?.message || "The file could not be imported."
        : "The import stopped before it finished. Some employees may already be added, so check the employee list. You can upload the same file again: anyone already added is skipped.");
    } finally {
      setLoading(false);
      if (input.current) input.current.value = "";
    }
  };

  useEffect(() => {
    if (results || error) outcome.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [results, error]);

  return (
    <div className="bg-white/5 border border-slate-200 dark:border-white/10 rounded-2xl p-6 space-y-6">
      <div>
        <h2 className="text-2xl font-semibold text-slate-900 dark:text-white mb-2">Mass Import Employees</h2>
        <p className="text-slate-500 dark:text-slate-400">Upload a CSV file to import multiple employees at once</p>
      </div>

      {/* Download Sample */}
      <div className="border-2 border-dashed border-slate-200 dark:border-white/20 rounded-lg p-6 text-center">
        <Download3D className="w-8 h-8 text-amber-400 mx-auto mb-3" />
        <h3 className="font-semibold text-slate-900 dark:text-white mb-2">Download Sample CSV</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
          Download a template with all required fields to fill in and upload
        </p>
        <Button
          onClick={handleDownloadSample}
          variant="outline"
          className="border-amber-400/50 text-amber-400 hover:bg-amber-400/10"
        >
          <Download className="w-4 h-4 mr-2" />
          Download Sample
        </Button>
      </div>

      {/* Upload CSV */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files?.[0]); }}
        className="rounded-lg border-2 border-dashed border-slate-200 p-6 text-center dark:border-white/20"
      >
        <input ref={input} type="file" accept=".csv,.txt" onChange={(e) => upload(e.target.files?.[0])} className="hidden" aria-label="Employee CSV file" />
        <Upload className="mx-auto mb-3 h-8 w-8 text-slate-500 dark:text-slate-400" aria-hidden="true" />
        <h3 className="mb-2 font-semibold text-slate-900 dark:text-white">Upload CSV File</h3>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">Select a CSV file or drop it here</p>
        <Button type="button" loading={loading} disabled={loading} onClick={() => input.current?.click()}>
          <Upload className="mr-2 h-4 w-4" />
          {loading ? "Importing..." : "Select CSV File"}
        </Button>
      </div>

      {/* Outcome */}
      <div ref={outcome} role="status" className="space-y-4 empty:hidden">
        {results?.imported > 0 && (
          <section className="rounded-lg border border-emerald-300 p-4 dark:border-emerald-500/40">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                <CheckCircle3D className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                {results.imported} {results.imported === 1 ? "employee" : "employees"} imported
              </h4>
              <Button href="/employees" variant="outline" size="sm">View employees</Button>
            </div>
            <ul className="mt-3 divide-y divide-slate-200 dark:divide-white/10">
              {results.employees?.map((e: any) => (
                <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2 text-sm">
                  <span className="min-w-0 break-words">
                    <strong className="font-medium text-slate-900 dark:text-white">{e.name}</strong>{" "}
                    <span className="text-slate-600 dark:text-slate-300">{e.email}</span>
                  </span>
                  <span className="text-slate-600 dark:text-slate-300">{[e.employee_code, e.designation, e.role].filter(Boolean).join(", ")}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {results?.failed > 0 && (
          <section className="rounded-lg border border-rose-300 p-4 dark:border-rose-500/40">
            <h4 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
              {results.failed} {results.failed === 1 ? "row" : "rows"} not imported
            </h4>
            <ul className="mt-3 space-y-1.5 text-sm text-slate-700 dark:text-slate-200">
              {results.errors.map((err: string) => <li key={err} className="break-words">{err}</li>)}
            </ul>
            <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">Correct these rows and upload the file again. Anyone already added is skipped.</p>
          </section>
        )}
        {results && !results.imported && !results.failed && (
          <p className="rounded-lg border border-slate-200 p-4 text-sm text-slate-700 dark:border-white/10 dark:text-slate-200">The file has no employee rows below the column names.</p>
        )}
        {error && (
          <p className="flex items-start gap-2 rounded-lg border border-rose-300 p-4 text-sm text-slate-900 dark:border-rose-500/40 dark:text-white">
            <AlertCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" /> {error}
          </p>
        )}
      </div>

      {/* CSV Format Info */}
      <div className="bg-slate-100/50 dark:bg-slate-900/50 rounded-lg p-4 space-y-2">
        <h4 className="font-semibold text-slate-900 dark:text-white text-sm">Required Fields:</h4>
        <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
          <div>• first_name (required)</div>
          <div>• last_name</div>
          <div>• email (required)</div>
          <div>• personal_email</div>
          <div>• employee_code</div>
          <div>• designation</div>
          <div>• team_id</div>
          <div>• joining_date (YYYY-MM-DD)</div>
          <div>• dob (YYYY-MM-DD)</div>
          <div>• gender (Male/Female/Other)</div>
          <div>• blood_group</div>
          <div>• marital_status</div>
          <div>• official_number</div>
          <div>• contact_number (personal)</div>
          <div>• alternate_contact_name</div>
          <div>• alternate_contact_number</div>
          <div>• permanent_address</div>
          <div>• current_address</div>
          <div>• password</div>
          <div>• role (Employee/Team Lead)</div>
        </div>
      </div>
    </div>
  );
}
