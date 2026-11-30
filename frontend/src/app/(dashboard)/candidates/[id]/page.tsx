"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import api from "@/services/api";
import EmployeeForm from "@/components/employees/EmployeeForm";
import { Alert, Page, Spinner, errMsg } from "@/components/clean";

export default function EditCandidatePage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get(`/candidates/${id}`)
      .then((r) => setData({ ...r.data.data.profile, ...r.data.data }))
      .catch((e) => setError(errMsg(e)));
  }, [id]);

  if (error) return <Page title="Edit candidate"><Alert>{error}</Alert></Page>;
  if (!data) return <Spinner />;

  return (
    <Page title="Edit candidate">
      <EmployeeForm candidate isEdit initialData={data} />
    </Page>
  );
}
