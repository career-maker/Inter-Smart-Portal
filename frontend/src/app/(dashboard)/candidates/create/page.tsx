"use client";

import EmployeeForm from "@/components/employees/EmployeeForm";
import { Page } from "@/components/clean";

export default function CreateCandidatePage() {
  return (
    <Page title="Add candidate" hint="Same details as an employee, plus the post applied for. The email and password are the candidate's sign-in.">
      <EmployeeForm candidate />
    </Page>
  );
}
