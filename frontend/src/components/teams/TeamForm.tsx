"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { X } from "lucide-react";
import api from "@/services/api";

import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const formSchema = z.object({
  name: z.string().min(1, "Team Name is required"),
  description: z.string().optional(),
  team_lead_id: z.string().optional(),
  secondary_lead_ids: z.array(z.number()),
});

type TeamFormProps = {
  initialData?: any;
  isEdit?: boolean;
  /** Already loaded employees; without it the form loads them itself. */
  employees?: any[];
};

export default function TeamForm({ initialData, isEdit, employees }: TeamFormProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [usersLoading, setUsersLoading] = useState(!employees);
  const [users, setUsers] = useState<any[]>(() => (employees ?? []).filter((u) => u.status === "Active"));

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: initialData?.name || "",
      description: initialData?.description || "",
      team_lead_id: initialData?.team_lead_id?.toString() || "none",
      secondary_lead_ids: initialData?.secondary_leads?.map((u: any) => u.id) ?? [],
    },
  });

  useEffect(() => {
    if (!employees) fetchUsers();
  }, []);

  const fetchUsers = async () => {
    setUsersLoading(true);
    try {
      // Fetch page 1 first to discover total pages
      const firstRes = await api.get(`/employees?page=1`);
      const firstPage = firstRes.data.data || [];
      const lastPage = firstRes.data.meta?.last_page ?? 1;

      // Fetch remaining pages in parallel
      let allEmployees: any[] = [...firstPage];
      if (lastPage > 1) {
        const pageNums = Array.from({ length: lastPage - 1 }, (_, i) => i + 2);
        const results = await Promise.all(pageNums.map((p) => api.get(`/employees?page=${p}`)));
        results.forEach((res) => {
          allEmployees = [...allEmployees, ...(res.data.data || [])];
        });
      }

      // Filter only active employees
      setUsers(allEmployees.filter((u: any) => u.status === 'Active'));
    } catch (e) {
      console.error("Failed to fetch users:", e);
      setUsers([]);
    } finally {
      setUsersLoading(false);
    }
  };

  async function onSubmit(values: z.infer<typeof formSchema>) {
    setIsLoading(true);
    try {
      const payload = {
        ...values,
        team_lead_id: values.team_lead_id === "none" ? null : values.team_lead_id,
      };

      if (isEdit) {
        await api.put(`/teams/${initialData.id}`, payload);
      } else {
        await api.post("/teams", payload);
      }
      router.push(`/teams?refresh=${Date.now()}`);
    } catch (e: any) {
      console.error(e);
      alert(e.response?.data?.message || "An error occurred");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <Card className="max-w-2xl mx-auto shadow-sm">
      <CardHeader>
        <CardTitle>{isEdit ? "Edit Team Details" : "Create New Team"}</CardTitle>
      </CardHeader>
      <CardContent>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            
            <FormField control={form.control} name="name" render={({ field }) => (
              <FormItem><FormLabel>Team Name *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <FormField control={form.control} name="description" render={({ field }) => (
              <FormItem><FormLabel>Description</FormLabel><FormControl><Textarea rows={4} {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <FormField control={form.control} name="team_lead_id" render={({ field }) => (
              <FormItem>
                <FormLabel>Team Lead</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || "none"}>
                  <FormControl><SelectTrigger><SelectValue placeholder="Select a team lead">{(id: string) => {
                    if (!id || id === "none") return "Unassigned";
                    const u = users.find((x) => String(x.id) === id) ?? (String(initialData?.team_lead?.id) === id ? initialData.team_lead : null);
                    return u ? `${u.first_name} ${u.last_name}` : "Loading...";
                  }}</SelectValue></SelectTrigger></FormControl>
                  <SelectContent className="z-50 max-h-[500px]">
                    <SelectItem value="none">Unassigned</SelectItem>
                    {usersLoading ? (
                      <div className="p-2 text-sm text-slate-500">Loading employees...</div>
                    ) : users.length > 0 ? (
                      users.map(u => <SelectItem key={u.id} value={u.id.toString()}>{u.first_name} {u.last_name}</SelectItem>)
                    ) : (
                      <div className="p-2 text-sm text-slate-500">No employees available</div>
                    )}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="secondary_lead_ids" render={({ field }) => (
              <SecondaryLeads
                users={users}
                saved={initialData?.secondary_leads ?? []}
                loading={usersLoading}
                primaryId={form.watch("team_lead_id")}
                value={field.value}
                onChange={field.onChange}
              />
            )} />

            <div className="flex justify-end gap-4 border-t pt-6">
              <Button type="button" variant="outline" href="/teams">Cancel</Button>
              <Button loading={isLoading} type="submit" disabled={isLoading}>{isLoading ? "Saving..." : "Save Team"}</Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}

/** Pick any number of secondary leads: chips for the chosen people, a searchable list below. */
function SecondaryLeads({ users, saved, loading, primaryId, value, onChange }: {
  users: any[];
  saved: any[];
  loading: boolean;
  primaryId?: string;
  value: number[];
  onChange: (ids: number[]) => void;
}) {
  const [search, setSearch] = useState("");
  const name = (u: any) => `${u.first_name} ${u.last_name ?? ""}`.trim();
  const q = search.trim().toLowerCase();
  const options = users.filter((u) => String(u.id) !== primaryId && (!q || `${name(u)} ${u.employee_code ?? ""}`.toLowerCase().includes(q)));
  const chosen = value.filter((id) => String(id) !== primaryId);
  const toggle = (id: number) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-slate-900 dark:text-white">Secondary Team Leads</legend>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        They see this team&apos;s data like the Team Lead. Leave and WFH requests stay with the Team Lead above, unless Approval Routing says otherwise. One person can be a secondary lead of several teams.
      </p>
      {chosen.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {chosen.map((id) => {
            const u = users.find((x) => x.id === id) ?? saved.find((x) => x.id === id);
            const label = u ? name(u) : "Employee";
            return (
              <li key={id}>
                <button type="button" onClick={() => toggle(id)} aria-label={`Remove ${label}`}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-800 dark:border-slate-600 dark:bg-slate-700 dark:text-slate-100">
                  {label} <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or code" aria-label="Search secondary team leads" />
      <div className="max-h-52 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700">
        {options.map((u) => (
          <label key={u.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm text-slate-800 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-700/50">
            <input type="checkbox" checked={value.includes(u.id)} onChange={() => toggle(u.id)} className="h-4 w-4" />
            <span className="min-w-0 flex-1 truncate">{name(u)}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">{u.team?.name}</span>
          </label>
        ))}
        {!options.length && <p className="p-3 text-sm text-slate-500 dark:text-slate-400">{loading ? "Loading employees..." : "No employees match."}</p>}
      </div>
    </fieldset>
  );
}
