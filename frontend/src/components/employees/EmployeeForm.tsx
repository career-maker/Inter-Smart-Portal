"use client";

import { useEffect, useState, useMemo } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import api from "@/services/api";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { LifeBuoy3D } from "@/components/ui/icons3d";
import { useAuthStore } from "@/store/auth";
import { toastManager } from "@/components/ui/toast";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { DateInput } from "@/components/ui/date-input";
import { PasswordInput } from "@/components/ui/password-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { differenceInYears, parseISO } from "date-fns";

/** The children fields are asked of people who are or were married. */
const mayHaveChildren = (status?: string) => ["Married", "Divorced", "Widowed"].includes(status ?? "");

const formSchema = z.object({
  // Personal Info
  first_name: z.string().min(1, "First Name is required"),
  last_name: z.string().optional(),
  dob: z.string().optional(),
  gender: z.string().optional(),
  blood_group: z.string().optional(),
  marital_status: z.string().optional(),
  spouse_name: z.string().max(100).optional(),
  spouse_occupation: z.string().max(100).optional(),
  has_children: z.enum(["", "yes", "no"]),
  children_ages: z.array(z.string()),

  // Address Info
  permanent_address: z.string().optional(),
  current_address: z.string().optional(),

  // Employment Info
  employee_code: z.string().min(1, "Employee Code is required"),
  designation: z.string().optional(),
  team_id: z.string().optional(),
  joining_date: z.string().optional(),
  role: z.string().min(1, "Role is required"),
  password: z.string().optional(),

  // Contact Info
  email: z.string().email("Invalid email"),
  personal_email: z.string().email("Invalid email").optional().or(z.literal("")),
  official_number: z.string().max(20, "At most 20 characters").optional(),
  contact_number: z.string().optional(),
  alternate_contact_name: z.string().max(100).optional(),
  alternate_contact_number: z.string().optional(),

  // Emergency Contact Assignment
  is_emergency_contact: z.boolean().optional(),
  // Candidates only: the post they applied for
  applied_role: z.string().optional(),
}).superRefine((v, ctx) => {
  if (v.has_children !== "yes" || !mayHaveChildren(v.marital_status)) return;
  if (!v.children_ages.length) ctx.addIssue({ code: "custom", path: ["has_children"], message: "Enter the number of children" });
  v.children_ages.forEach((age, i) => {
    if (!/^\d{1,2}$/.test(age.trim()) || Number(age) > 80) ctx.addIssue({ code: "custom", path: ["children_ages", i], message: "Enter an age from 0 to 80" });
  });
});

type FormValues = z.infer<typeof formSchema>;

/** Saved employee or candidate to form values. children_ages: null = not said, [] = none. */
const toForm = (d?: any): FormValues => ({
  first_name: d?.first_name || "",
  last_name: d?.last_name || "",
  dob: d?.dob || "",
  gender: d?.gender || "",
  blood_group: d?.blood_group || "",
  marital_status: d?.marital_status || "",
  spouse_name: d?.spouse_name || "",
  spouse_occupation: d?.spouse_occupation || "",
  has_children: Array.isArray(d?.children_ages) ? (d.children_ages.length ? "yes" : "no") : "",
  children_ages: Array.isArray(d?.children_ages) ? d.children_ages.map(String) : [],
  permanent_address: d?.permanent_address || "",
  current_address: d?.current_address || "",
  employee_code: d?.employee_code || "",
  designation: d?.designation || "",
  team_id: d?.team_id ? d.team_id.toString() : "none",
  joining_date: d?.joining_date || "",
  role: d?.role || "Employee",
  password: "",
  email: d?.email || "",
  personal_email: d?.personal_email || "",
  official_number: d?.official_number || "",
  contact_number: d?.contact_number || "",
  alternate_contact_name: d?.alternate_contact_name || "",
  alternate_contact_number: d?.alternate_contact_number || "",
  is_emergency_contact: Boolean(d?.is_emergency_contact),
  applied_role: d?.applied_role || "",
});

const MAX_CHILDREN = 15;

type EmployeeFormProps = {
  initialData?: any;
  isEdit?: boolean;
  /** Candidate mode: same fields plus "Applied post", saved to /candidates. */
  candidate?: boolean;
};

export default function EmployeeForm({ initialData, isEdit, candidate }: EmployeeFormProps) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [teams, setTeams] = useState<any[]>([]);
  const roles = candidate ? ["Employee", "Team Lead"] : ["Super Admin", "Team Lead", "Employee"];
  const listPath = candidate ? "/candidates" : "/employees";

  const user = useAuthStore((state) => state.user);
  const userRoleStr = (user?.role || "").toLowerCase();
  const isSuperAdmin =
    userRoleStr.includes("super admin") ||
    userRoleStr === "admin" ||
    (Array.isArray((user as any)?.roles) &&
      (user as any).roles.some(
        (r: any) =>
          typeof r === "string" &&
          (r.toLowerCase().includes("admin") || r.toLowerCase().includes("super"))
      ));

  const form = useForm<FormValues>({ resolver: zodResolver(formSchema), defaultValues: toForm(initialData) });
  // the current address follows the permanent one while this is ticked
  const [sameAddress, setSameAddress] = useState(false);

  useEffect(() => {
    if (!initialData) return;
    form.reset(toForm(initialData));
    setSameAddress(Boolean(initialData.permanent_address) && initialData.permanent_address === initialData.current_address);
  }, [initialData, form]);

  const maritalStatus = useWatch({ control: form.control, name: "marital_status" });
  const hasChildren = useWatch({ control: form.control, name: "has_children" });
  const childrenAges = useWatch({ control: form.control, name: "children_ages" });
  const permanentAddress = useWatch({ control: form.control, name: "permanent_address" });
  useEffect(() => {
    if (sameAddress) form.setValue("current_address", permanentAddress, { shouldDirty: true });
  }, [sameAddress, permanentAddress, form]);

  const setChildCount = (n: number) => {
    const ages = form.getValues("children_ages");
    form.setValue("children_ages", Array.from({ length: Math.max(0, Math.min(MAX_CHILDREN, n || 0)) }, (_, k) => ages[k] ?? ""), { shouldDirty: true });
    form.clearErrors(["has_children", "children_ages"]);
  };

  useEffect(() => {
    async function fetchTeams() {
      try {
        const res = await api.get("/teams");
        setTeams(res.data.data || res.data || []);
      } catch (error) {
        console.error("Failed to fetch teams", error);
      }
    }
    fetchTeams();
  }, []);

  const dob = useWatch({ control: form.control, name: "dob" });
  const joiningDate = useWatch({ control: form.control, name: "joining_date" });

  const calculatedAge = useMemo(() => {
    if (!dob) return "";
    try {
      const age = differenceInYears(new Date(), parseISO(dob));
      return Number.isNaN(age) ? "" : `${age} years`;
    } catch {
      return "";
    }
  }, [dob]);

  async function onSubmit(form_values: FormValues) {
    const { has_children, children_ages, ...values } = form_values;
    if (candidate && !values.applied_role?.trim()) {
      form.setError("applied_role", { message: "Applied post is required" });
      return;
    }
    if (candidate && !isEdit && (values.password || "").length < 10) {
      form.setError("password", { message: "Password must be at least 10 characters" });
      return;
    }
    setIsLoading(true);
    try {
      const payload = {
        ...values,
        team_id: !values.team_id || values.team_id === "none" ? null : Number(values.team_id),
        is_emergency_contact: Boolean(values.is_emergency_contact),
        spouse_name: values.marital_status === "Married" ? values.spouse_name : "",
        spouse_occupation: values.marital_status === "Married" ? values.spouse_occupation : "",
        children_ages: !mayHaveChildren(values.marital_status) ? null : has_children === "yes" ? children_ages.map(Number) : has_children === "no" ? [] : null,
      };

      if (candidate) {
        if (!payload.password) delete payload.password;
        if (isEdit) await api.put(`/candidates/${initialData.id}`, payload);
        else await api.post("/candidates", payload);
        toastManager.add({ type: "success", title: "Candidate saved", description: "The candidate can sign in with this email and password." });
        router.push(`/candidates?refresh=${Date.now()}`);
        return;
      }
      if (isEdit) {
        if (!payload.password) delete payload.password;
        await api.put(`/employees/${initialData.id}`, payload);
        toastManager.add({
          type: "success",
          title: "Employee Profile Saved",
          description: "Employee details and department have been updated successfully.",
        });
      } else {
        await api.post("/employees", payload);
        toastManager.add({
          type: "success",
          title: "Employee Created",
          description: "New employee profile created successfully.",
        });
      }
      router.push(`/employees?refresh=${Date.now()}`);
    } catch (e: any) {
      console.error(e);
      alert(e.response?.data?.message || "An error occurred");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6 max-w-4xl mx-auto pb-10">
        
        {/* PERSONAL INFORMATION */}
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle>Personal Information</CardTitle>
            <CardDescription>Basic personal details of the employee.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormField control={form.control} name="first_name" render={({ field }) => (
              <FormItem><FormLabel>First Name *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="last_name" render={({ field }) => (
              <FormItem><FormLabel>Last Name</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            
            <FormField control={form.control} name="dob" render={({ field }) => (
              <FormItem><FormLabel>Date of Birth</FormLabel><FormControl><DateInput {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            
            <FormItem>
              <FormLabel>Age (Automatically Calculated)</FormLabel>
              <FormControl>
                <Input value={calculatedAge} disabled className="bg-gray-50 text-gray-700 font-medium" placeholder="Select DOB first" />
              </FormControl>
            </FormItem>

            <FormField control={form.control} name="gender" render={({ field }) => (
              <FormItem>
                <FormLabel>Gender</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || ""}>
                  <FormControl><SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger></FormControl>
                  <SelectContent>
                    <SelectItem value="Male">Male</SelectItem>
                    <SelectItem value="Female">Female</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="blood_group" render={({ field }) => (
              <FormItem><FormLabel>Blood Group</FormLabel><FormControl><Input placeholder="e.g. O+, A-" {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <FormField control={form.control} name="marital_status" render={({ field }) => (
              <FormItem>
                <FormLabel>Marital Status</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || ""}>
                  <FormControl><SelectTrigger><SelectValue placeholder="Select status" /></SelectTrigger></FormControl>
                  <SelectContent>
                    <SelectItem value="Single">Single</SelectItem>
                    <SelectItem value="Married">Married</SelectItem>
                    <SelectItem value="Divorced">Divorced</SelectItem>
                    <SelectItem value="Widowed">Widowed</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            {maritalStatus === "Married" && (
              <>
                <FormField control={form.control} name="spouse_name" render={({ field }) => (
                  <FormItem className="md:col-start-1"><FormLabel>Spouse Name</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="spouse_occupation" render={({ field }) => (
                  <FormItem><FormLabel>Spouse Occupation</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </>
            )}

            {mayHaveChildren(maritalStatus) && <FormField control={form.control} name="has_children" render={({ field }) => (
              <FormItem className="md:col-start-1">
                <FormLabel>Children</FormLabel>
                <Select value={field.value} onValueChange={(v) => { field.onChange(v ?? ""); if (v === "yes" && !childrenAges.length) setChildCount(1); }}>
                  <FormControl><SelectTrigger><SelectValue placeholder="Does the employee have children?">{(v: string) => (v === "yes" ? "Yes" : v === "no" ? "No" : "Does the employee have children?")}</SelectValue></SelectTrigger></FormControl>
                  <SelectContent>
                    <SelectItem value="yes">Yes</SelectItem>
                    <SelectItem value="no">No</SelectItem>
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />}

            {mayHaveChildren(maritalStatus) && hasChildren === "yes" && (
              <>
                <FormItem>
                  <FormLabel>Number of Children</FormLabel>
                  <FormControl>
                    <Input type="number" inputMode="numeric" min={1} max={MAX_CHILDREN} value={childrenAges.length || ""} onChange={(e) => setChildCount(parseInt(e.target.value, 10))} />
                  </FormControl>
                </FormItem>
                {childrenAges.length > 0 && (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:col-span-2 md:grid-cols-4">
                    {childrenAges.map((_, k) => (
                      <FormField key={k} control={form.control} name={`children_ages.${k}`} render={({ field }) => (
                        <FormItem><FormLabel>Child {k + 1} Age</FormLabel><FormControl><Input type="number" inputMode="numeric" min={0} max={80} placeholder="Years" {...field} /></FormControl><FormMessage /></FormItem>
                      )} />
                    ))}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* ADDRESS INFORMATION */}
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle>Address Information</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormField control={form.control} name="permanent_address" render={({ field }) => (
              <FormItem><FormLabel>Permanent Address</FormLabel><FormControl><Textarea className="resize-none" rows={3} {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="current_address" render={({ field }) => (
              <FormItem>
                <FormLabel>Current Address</FormLabel>
                <FormControl><Textarea className="resize-none" rows={3} {...field} readOnly={sameAddress} /></FormControl>
                <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                  <input type="checkbox" className="h-4 w-4 cursor-pointer accent-[var(--portal-primary-color)]" checked={sameAddress} onChange={(e) => setSameAddress(e.target.checked)} />
                  Same as permanent address
                </label>
                <FormMessage />
              </FormItem>
            )} />
          </CardContent>
        </Card>

        {/* EMPLOYMENT INFORMATION */}
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle>Employment Information</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {candidate && (
              <FormField control={form.control} name="applied_role" render={({ field }) => (
                <FormItem className="md:col-span-2"><FormLabel>Applied post *</FormLabel><FormControl><Input placeholder="For the role of" {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            )}
            <FormField control={form.control} name="employee_code" render={({ field }) => (
              <FormItem><FormLabel>Employee Code *</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="designation" render={({ field }) => (
              <FormItem><FormLabel>Designation</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />

            <FormField control={form.control} name="team_id" render={({ field }) => (
              <FormItem>
                <FormLabel>Department / Team</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || "none"}>
                  <FormControl>
                    <SelectTrigger>
                      <SelectValue placeholder={teams.length === 0 ? "Loading departments..." : "Select a department / team"} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectItem value="none">Unassigned</SelectItem>
                    {teams.map(t => <SelectItem key={t.id} value={t.id.toString()}>{t.name}</SelectItem>)}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <FormField control={form.control} name="role" render={({ field }) => (
              <FormItem>
                <FormLabel>Role *</FormLabel>
                <Select onValueChange={field.onChange} value={field.value || "Employee"}>
                  <FormControl><SelectTrigger><SelectValue placeholder="Select a role" /></SelectTrigger></FormControl>
                  <SelectContent>
                    {roles.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )} />

            <div className="md:col-span-2 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <FormField control={form.control} name="joining_date" render={({ field }) => (
                  <FormItem><FormLabel>Joining Date</FormLabel><FormControl><DateInput {...field} /></FormControl><FormMessage /></FormItem>
                )} />
              </div>
            </div>

            {(!isEdit || candidate) && (
              <FormField control={form.control} name="password" render={({ field }) => (
                <FormItem><FormLabel>{candidate ? (isEdit ? "New login password (leave blank to keep)" : "Login password *") : "Initial Password *"}</FormLabel><FormControl><PasswordInput {...field} /></FormControl><FormMessage /></FormItem>
              )} />
            )}
          </CardContent>
        </Card>

        {/* CONTACT INFORMATION */}
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle>Contact Information</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <FormField control={form.control} name="email" render={({ field }) => (
              <FormItem><FormLabel>Official Email ID *</FormLabel><FormControl><Input type="email" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="personal_email" render={({ field }) => (
              <FormItem><FormLabel>Personal Email ID</FormLabel><FormControl><Input type="email" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="official_number" render={({ field }) => (
              <FormItem><FormLabel>Official Number</FormLabel><FormControl><Input type="tel" {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="contact_number" render={({ field }) => (
              <FormItem><FormLabel>Personal Number</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="alternate_contact_name" render={({ field }) => (
              <FormItem><FormLabel>Alternative Contact Name</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
            <FormField control={form.control} name="alternate_contact_number" render={({ field }) => (
              <FormItem><FormLabel>Alternative Contact Number</FormLabel><FormControl><Input {...field} /></FormControl><FormMessage /></FormItem>
            )} />
          </CardContent>
        </Card>

        {/* EMERGENCY CONTACT ASSIGNMENT (SUPER ADMIN) */}
        {isSuperAdmin && (
          <Card className="shadow-sm border-purple-200/80 dark:border-purple-800/40 bg-purple-50/25 dark:bg-purple-950/10">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2 text-slate-900 dark:text-white">
                <LifeBuoy3D className="w-5 h-5 text-[var(--portal-primary-color)] dark:text-purple-400 shrink-0" />
                <span>Emergency Contact Settings</span>
              </CardTitle>
              <CardDescription>
                Configure emergency contact designation for company-wide visibility.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <FormField
                control={form.control}
                name="is_emergency_contact"
                render={({ field }) => (
                  <FormItem className="flex flex-row items-center justify-between rounded-xl border border-purple-200/70 dark:border-purple-800/40 p-4 bg-white dark:bg-slate-800/80 shadow-xs">
                    <div className="space-y-1 pr-4">
                      <FormLabel className="text-sm font-semibold text-slate-900 dark:text-white cursor-pointer flex items-center gap-2">
                        <span>Assign this employee as emergency contact</span>
                        {field.value && (
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                            Assigned
                          </span>
                        )}
                      </FormLabel>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        When assigned, this employee's name, department, email ID, and phone number will appear in the emergency contact names list on the dashboard.
                      </p>
                    </div>
                    <FormControl>
                      <Switch
                        checked={Boolean(field.value)}
                        onCheckedChange={field.onChange}
                      />
                    </FormControl>
                  </FormItem>
                )}
              />
            </CardContent>
          </Card>
        )}

        <div className="flex justify-end gap-4">
          <Button type="button" variant="outline" size="lg" className="rounded-xl cursor-pointer" href={listPath}>Cancel</Button>
          <Button loading={isLoading} type="submit" size="lg" className="rounded-xl bg-[var(--portal-primary-color)] hover:bg-[var(--portal-hover-color)] !text-white font-semibold cursor-pointer shadow-sm" disabled={isLoading}>{isLoading ? "Saving..." : candidate ? "Save Candidate" : "Save Employee Profile"}</Button>
        </div>
      </form>
    </Form>
  );
}
