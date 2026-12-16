import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useFieldArray, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useParams } from "react-router-dom";
import { z } from "zod";
import { api } from "./services/api";
import type {
  ProjectDetail,
  ProjectDocument,
  ProjectDocumentType,
  ProjectDraftPayload,
  ProjectListItem,
  ProjectStatus
} from "./types";

const statusLabels: Record<ProjectStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  UNDER_REVIEW: "Under review",
  INFORMATION_REQUESTED: "Information requested",
  RESUBMITTED: "Resubmitted",
  WITHDRAWN: "Withdrawn"
};

const documentTypeLabels: Record<ProjectDocumentType, string> = {
  COUNTY_BUILDING_APPROVAL: "County building approval",
  NCA_REGISTRATION_EVIDENCE: "NCA registration evidence",
  ARCHITECTURAL_DRAWINGS: "Architectural drawings",
  STRUCTURAL_DRAWINGS: "Structural drawings",
  ARCHITECT_DETAILS: "Architect details",
  STRUCTURAL_ENGINEER_DETAILS: "Structural engineer details",
  CONTRACTOR_DETAILS: "Contractor details",
  OTHER: "Other"
};

const documentTypes = Object.keys(documentTypeLabels) as ProjectDocumentType[];

const projectFormSchema = z.object({
  name: z.string().trim().min(2, "Enter a project name").max(200),
  description: z.string().max(5000),
  projectType: z.string().min(1, "Select a project type"),
  constructionType: z.string().min(1, "Select a construction type"),
  intendedUse: z.string().trim().min(1, "Describe the intended use").max(150),
  developerOrganization: z.string().max(200),
  constructionStatus: z.enum(["NOT_STARTED", "IN_PROGRESS", "PAUSED", "COMPLETED"]),
  siteAddress: z.string().trim().min(1, "Enter the site address").max(500),
  county: z.string().trim().min(1, "Enter the county").max(100),
  subCounty: z.string().max(150),
  ward: z.string().max(150),
  latitude: z.number().finite().min(-90).max(90).nullable(),
  longitude: z.number().finite().min(-180).max(180).nullable(),
  parcelNumber: z.string().max(100),
  estimatedStartDate: z.string(),
  estimatedCompletionDate: z.string(),
  numberOfFloors: z.number().int().positive().max(300).nullable(),
  members: z.array(z.object({
    fullName: z.string().trim().min(1, "Enter a name").max(200),
    organizationName: z.string().max(200),
    professionalRole: z.string().trim().min(1, "Enter a professional role").max(100),
    registrationNumber: z.string().max(100),
    email: z.union([z.literal(""), z.string().email()]),
    phoneNumber: z.string().max(40)
  }))
}).superRefine((project, context) => {
  if ((project.latitude === null) !== (project.longitude === null)) {
    context.addIssue({ code: "custom", path: ["latitude"], message: "Enter both coordinates or leave both blank" });
  }
  if (project.estimatedStartDate && project.estimatedCompletionDate &&
      project.estimatedCompletionDate < project.estimatedStartDate) {
    context.addIssue({ code: "custom", path: ["estimatedCompletionDate"], message: "Completion date must be on or after the start date" });
  }
});

type ProjectFormValues = z.infer<typeof projectFormSchema>;

const blankProject: ProjectFormValues = {
  name: "",
  description: "",
  projectType: "",
  constructionType: "",
  intendedUse: "",
  developerOrganization: "",
  constructionStatus: "NOT_STARTED",
  siteAddress: "",
  county: "Nairobi",
  subCounty: "",
  ward: "",
  latitude: null,
  longitude: null,
  parcelNumber: "",
  estimatedStartDate: "",
  estimatedCompletionDate: "",
  numberOfFloors: null,
  members: []
};

function projectToForm(project: ProjectDetail): ProjectFormValues {
  return {
    name: project.name,
    description: project.description || "",
    projectType: project.projectType,
    constructionType: project.constructionType,
    intendedUse: project.intendedUse,
    developerOrganization: project.developerOrganization || "",
    constructionStatus: project.constructionStatus,
    siteAddress: project.siteAddress,
    county: project.county,
    subCounty: project.subCounty || "",
    ward: project.ward || "",
    latitude: project.latitude,
    longitude: project.longitude,
    parcelNumber: project.parcelNumber || "",
    estimatedStartDate: project.estimatedStartDate?.slice(0, 10) || "",
    estimatedCompletionDate: project.estimatedCompletionDate?.slice(0, 10) || "",
    numberOfFloors: project.numberOfFloors,
    members: project.members.map((member) => ({
      fullName: member.fullName,
      organizationName: member.organizationName || "",
      professionalRole: member.professionalRole,
      registrationNumber: member.registrationNumber || "",
      email: member.email || "",
      phoneNumber: member.phoneNumber || ""
    }))
  };
}

function formToPayload(values: ProjectFormValues): ProjectDraftPayload {
  return {
    name: values.name.trim(),
    description: values.description.trim() || null,
    projectType: values.projectType,
    constructionType: values.constructionType,
    intendedUse: values.intendedUse.trim(),
    developerOrganization: values.developerOrganization.trim() || null,
    constructionStatus: values.constructionStatus,
    siteAddress: values.siteAddress.trim(),
    county: values.county.trim(),
    subCounty: values.subCounty.trim() || null,
    ward: values.ward.trim() || null,
    latitude: values.latitude,
    longitude: values.longitude,
    parcelNumber: values.parcelNumber.trim() || null,
    estimatedStartDate: values.estimatedStartDate || null,
    estimatedCompletionDate: values.estimatedCompletionDate || null,
    numberOfFloors: values.numberOfFloors,
    members: values.members.map((member) => ({
      fullName: member.fullName.trim(),
      organizationName: member.organizationName.trim() || null,
      professionalRole: member.professionalRole.trim(),
      registrationNumber: member.registrationNumber.trim() || null,
      email: member.email || null,
      phoneNumber: member.phoneNumber.trim() || null
    }))
  };
}

function ProjectStatusPill({ status }: { status: ProjectStatus }) {
  return <span className={`status project-status ${status.toLowerCase().replaceAll("_", "-")}`}>{statusLabels[status]}</span>;
}

export function ProjectListPage({ authority = false }: { authority?: boolean }) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const query = new URLSearchParams({ page: "1", limit: "50" });
  if (search.trim()) query.set("search", search.trim());
  if (status) query.set("status", status);
  const result = useQuery({
    queryKey: ["projects", authority ? "authority" : "developer", search, status],
    queryFn: () => api.projects(query)
  });
  const projects = result.data?.projects ?? [];
  const detailPath = authority ? "/authority/projects" : "/projects";

  return <div>
    <div className="page-heading">
      <div><p className="eyebrow">{authority ? "Authority workspace" : "Developer workspace"}</p><h1>{authority ? "Project reviews" : "My projects"}</h1></div>
      {!authority && <Link className="button primary" to="/projects/new">Register a project</Link>}
    </div>
    <div className="toolbar project-toolbar">
      <input className="search" aria-label="Search projects" placeholder="Search reference or name" value={search} onChange={(event) => setSearch(event.target.value)} />
      <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
        <option value="">All statuses</option>
        {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
    </div>
    {result.isLoading ? <div className="page-state">Loading projects…</div>
      : result.isError ? <div className="alert error">Unable to load projects. {result.error.message}</div>
        : projects.length === 0 ? <div className="empty-state"><div><h3>No projects found</h3><p>{authority ? "No projects match these filters." : "Create a draft to register project details and manage supporting documents."}</p></div></div>
          : <div className="table-wrap"><table className="project-table"><thead><tr>
            <th>Project</th>{authority && <th>Developer</th>}<th>Location</th><th>Status</th><th>Documents</th><th>Updated</th>
          </tr></thead><tbody>{projects.map((project: ProjectListItem) => <tr key={project.id}>
            <td><Link className="table-link" to={`${detailPath}/${project.id}`}><strong>{project.name}</strong><small>{project.reference}</small></Link></td>
            {authority && <td>{project.developer.firstName} {project.developer.lastName}<small>{project.developer.email}</small></td>}
            <td>{[project.ward, project.subCounty, project.county].filter(Boolean).join(", ")}</td>
            <td><ProjectStatusPill status={project.status} /></td>
            <td>{project._count.documents}</td>
            <td>{new Date(project.updatedAt).toLocaleDateString()}</td>
          </tr>)}</tbody></table><div className="list-summary">{result.data?.pagination.total} project{result.data?.pagination.total === 1 ? "" : "s"}</div></div>}
  </div>;
}

export function ProjectFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [responseText, setResponseText] = useState("");
  const projectQuery = useQuery({
    queryKey: ["project", id],
    queryFn: () => api.project(id!),
    enabled: Boolean(id),
    retry: false
  });
  const project = projectQuery.data;
  const form = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: blankProject
  });
  const members = useFieldArray({ control: form.control, name: "members" });

  useEffect(() => {
    if (project) form.reset(projectToForm(project));
  }, [project, form]);

  useEffect(() => {
    if (!form.formState.isDirty) return;
    const preventLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", preventLeave);
    return () => window.removeEventListener("beforeunload", preventLeave);
  }, [form.formState.isDirty]);

  const editable = !project || project.status === "DRAFT" || project.status === "INFORMATION_REQUESTED";
  const save = async (values: ProjectFormValues) => {
    const payload = formToPayload(values);
    if (!id) {
      const created = await api.createProject(payload);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      navigate(`/projects/${created.id}/edit`, { replace: true });
      return created.id;
    }
    if (project?.status === "INFORMATION_REQUESTED") return id;
    if (!project) throw new Error("Project details have not loaded");
    const updated = await api.updateProject(id, payload, project.updatedAt);
    await queryClient.invalidateQueries({ queryKey: ["project", id] });
    await queryClient.invalidateQueries({ queryKey: ["projects"] });
    form.reset(values);
    setNotice("Draft saved.");
    return updated.id;
  };

  const saveDraft = form.handleSubmit(async (values) => {
    setError("");
    setNotice("");
    try {
      await save(values);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The draft could not be saved.");
    }
  });

  const submitProject = form.handleSubmit(async (values) => {
    const summary = `Submit "${values.name}" at ${values.siteAddress}, ${values.county} for administrative review?`;
    if (!window.confirm(summary)) return;
    setError("");
    try {
      const projectId = await save(values);
      await api.submitProject(projectId);
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      await queryClient.invalidateQueries({ queryKey: ["project", projectId] });
      navigate(`/projects/${projectId}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The project could not be submitted.");
    }
  });

  const respondAndResubmit = form.handleSubmit(async (values) => {
    if (!project || !responseText.trim()) return;
    const request = project.reviewRequests.find((item) => item.status === "OPEN");
    if (!request) {
      setError("There is no open information request to respond to.");
      return;
    }
    if (!window.confirm(`Submit your response and any changes for ${project.reference}?`)) return;
    setError("");
    try {
      await api.respondToProjectRequest(id!, {
        requestId: request.id,
        response: responseText.trim(),
        expectedUpdatedAt: project.updatedAt,
        changes: formToPayload(values)
      });
      await queryClient.invalidateQueries({ queryKey: ["project", id] });
      await queryClient.invalidateQueries({ queryKey: ["projects"] });
      navigate(`/projects/${id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The response could not be submitted.");
    }
  });

  if (id && projectQuery.isLoading) return <div className="page-state">Loading project…</div>;
  if (id && (projectQuery.isError || !project)) return <div className="alert error">Unable to load this project. {projectQuery.error?.message}</div>;
  if (!editable) return <div className="page-state"><h2>This project is read-only</h2><p>Project details can no longer be changed in its current status.</p><Link className="button primary" to={`/projects/${id}`}>View project</Link></div>;

  const inputNumber = (name: "latitude" | "longitude" | "numberOfFloors", label: string, attributes: { min?: number; max?: number; step?: number } = {}) => (
    <label>{label}<input type="number" {...attributes} {...form.register(name, { setValueAs: (value: string) => value === "" ? null : Number(value) })} /></label>
  );
  const fieldError = (name: keyof ProjectFormValues) => {
    const issue = form.formState.errors[name];
    return issue?.message ? <small className="field-error">{String(issue.message)}</small> : null;
  };

  return <div>
    <div className="page-heading">
      <div><p className="eyebrow">Project registration</p><h1>{project ? "Edit project draft" : "Register a project"}</h1></div>
      {project && <ProjectStatusPill status={project.status} />}
    </div>
    {project?.status === "INFORMATION_REQUESTED" && <div className="alert review-callout"><strong>Information requested</strong><p>{project.reviewRequests.find((item) => item.status === "OPEN")?.message || "Review the open request below and respond before resubmitting."}</p></div>}
    {error && <div className="alert error">{error}</div>}
    {notice && <div className="alert success">{notice}</div>}

    <form className="project-form" onSubmit={(event) => event.preventDefault()}>
      <section className="panel">
        <h2>Project details</h2>
        <div className="grid-two">
          <label>Project name<input {...form.register("name")} />{fieldError("name")}</label>
          <label>Project type<select {...form.register("projectType")}><option value="">Select type</option><option>Residential</option><option>Commercial</option><option>Industrial</option><option>Institutional</option><option>Mixed use</option><option>Infrastructure</option><option>Other</option></select>{fieldError("projectType")}</label>
          <label>Construction type<select {...form.register("constructionType")}><option value="">Select type</option><option>New construction</option><option>Renovation</option><option>Extension</option><option>Change of use</option><option>Other</option></select>{fieldError("constructionType")}</label>
          <label>Intended use<input placeholder="e.g. residential apartments" {...form.register("intendedUse")} />{fieldError("intendedUse")}</label>
          <label>Developer / organization<input {...form.register("developerOrganization")} /></label>
          <label>Construction status<select {...form.register("constructionStatus")}><option value="NOT_STARTED">Not started</option><option value="IN_PROGRESS">In progress</option><option value="PAUSED">Paused</option><option value="COMPLETED">Completed</option></select></label>
        </div>
        <label className="full-field">Project description<textarea rows={4} {...form.register("description")} /></label>
      </section>

      <section className="panel">
        <h2>Site location</h2>
        <label>Site address<input {...form.register("siteAddress")} />{fieldError("siteAddress")}</label>
        <div className="grid-two">
          <label>County<input {...form.register("county")} />{fieldError("county")}</label>
          <label>Sub-county<input {...form.register("subCounty")} /></label>
          <label>Ward<input {...form.register("ward")} /></label>
          <label>Parcel number<input {...form.register("parcelNumber")} /></label>
          {inputNumber("latitude", "Latitude", { min: -90, max: 90, step: 0.000001 })}
          {inputNumber("longitude", "Longitude", { min: -180, max: 180, step: 0.000001 })}
          {inputNumber("numberOfFloors", "Number of floors", { min: 1, max: 300, step: 1 })}
          {fieldError("latitude")}
        </div>
        <div className="grid-two">
          <label>Estimated start date<input type="date" {...form.register("estimatedStartDate")} /></label>
          <label>Estimated completion date<input type="date" {...form.register("estimatedCompletionDate")} />{fieldError("estimatedCompletionDate")}</label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading"><div><h2>Project team</h2><p>Add the professionals associated with the project.</p></div><button className="button secondary" type="button" onClick={() => members.append({ fullName: "", organizationName: "", professionalRole: "", registrationNumber: "", email: "", phoneNumber: "" })}>Add team member</button></div>
        {members.fields.length === 0 && <p className="muted">No team members added.</p>}
        {members.fields.map((member, index) => <div className="member-card" key={member.id}>
          <div className="panel-heading"><strong>Team member {index + 1}</strong><button className="text-button danger-text" type="button" onClick={() => members.remove(index)}>Remove</button></div>
          <div className="grid-two">
            <label>Full name<input {...form.register(`members.${index}.fullName`)} />{form.formState.errors.members?.[index]?.fullName?.message}</label>
            <label>Professional role<input placeholder="Architect, engineer, contractor…" {...form.register(`members.${index}.professionalRole`)} /></label>
            <label>Organization<input {...form.register(`members.${index}.organizationName`)} /></label>
            <label>Registration number<input {...form.register(`members.${index}.registrationNumber`)} /></label>
            <label>Email<input type="email" {...form.register(`members.${index}.email`)} /></label>
            <label>Phone<input {...form.register(`members.${index}.phoneNumber`)} /></label>
          </div>
        </div>)}
      </section>

      {project && <ProjectDocumentsPanel project={project} canUpload={project.status === "DRAFT" || project.status === "INFORMATION_REQUESTED"} />}

      {project?.status === "INFORMATION_REQUESTED" && <section className="panel">
        <h2>Response to authority</h2>
        <label>Response<textarea rows={4} value={responseText} onChange={(event) => setResponseText(event.target.value)} placeholder="Explain how you addressed the requested information." /></label>
      </section>}

      <div className="form-actions">
        {project && <Link className="button secondary" to={`/projects/${project.id}`}>Cancel</Link>}
        {project?.status === "INFORMATION_REQUESTED"
          ? <button className="button primary" type="button" disabled={!responseText.trim() || form.formState.isSubmitting} onClick={() => void respondAndResubmit()}>Respond and resubmit</button>
          : <><button className="button secondary" type="button" disabled={form.formState.isSubmitting} onClick={() => void saveDraft()}>Save draft</button>
            <button className="button primary" type="button" disabled={form.formState.isSubmitting} onClick={() => void submitProject()}>{form.formState.isSubmitting ? "Saving…" : "Submit for administrative review"}</button></>}
      </div>
      <p className="compliance-note">Submission begins administrative review only. It is not statutory approval, a building permit, or a structural safety certification.</p>
    </form>
  </div>;
}

function ProjectDocumentsPanel({ project, canUpload }: { project: ProjectDetail; canUpload: boolean }) {
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [documentName, setDocumentName] = useState("");
  const [documentType, setDocumentType] = useState<ProjectDocumentType>("OTHER");
  const [replaceDocumentId, setReplaceDocumentId] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const upload = async () => {
    if (!file) {
      setError("Select a PDF, PNG, or JPEG file to upload.");
      return;
    }
    const replacedDocument = project.documents.find((item) => item.id === replaceDocumentId);
    const uploadDocumentName = replacedDocument?.documentName || documentName.trim();
    const uploadDocumentType = replacedDocument?.documentType || documentType;
    if (!uploadDocumentName) {
      setError("Enter a document name.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await api.uploadProjectDocument(project.id, {
        file,
        documentType: uploadDocumentType,
        documentName: uploadDocumentName,
        replaceDocumentId: replaceDocumentId || undefined
      });
      await queryClient.invalidateQueries({ queryKey: ["project", project.id] });
      setFile(null);
      setDocumentName("");
      setReplaceDocumentId("");
      const input = document.getElementById(`document-file-${project.id}`) as HTMLInputElement | null;
      if (input) input.value = "";
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The document could not be uploaded.");
    } finally {
      setSaving(false);
    }
  };

  return <section className="panel">
    <div className="panel-heading"><div><h2>Supporting documents</h2><p>Private files. Accepted formats: PDF, PNG, and JPEG.</p></div></div>
    {project.documents.length === 0 ? <p className="muted">No documents uploaded yet.</p> : <DocumentList projectId={project.id} documents={project.documents} />}
    {canUpload && <div className="upload-box">
      <h3>{replaceDocumentId ? "Upload a new version" : "Add a document"}</h3>
      <div className="grid-two">
        {!replaceDocumentId && <>
          <label>Document type<select value={documentType} onChange={(event) => setDocumentType(event.target.value as ProjectDocumentType)}>{documentTypes.map((type) => <option key={type} value={type}>{documentTypeLabels[type]}</option>)}</select></label>
          <label>Document name<input value={documentName} onChange={(event) => setDocumentName(event.target.value)} placeholder="e.g. Site plan" /></label>
        </>}
        <label>File<input id={`document-file-${project.id}`} type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" onChange={(event) => setFile(event.target.files?.[0] || null)} /></label>
        <label>Replace existing document<select value={replaceDocumentId} onChange={(event) => setReplaceDocumentId(event.target.value)}><option value="">Upload as a new document</option>{project.documents.map((item) => <option key={item.id} value={item.id}>{item.documentName}</option>)}</select></label>
      </div>
      {replaceDocumentId && <p className="muted">The existing document name and type will be kept for this new version.</p>}
      {error && <div className="alert error">{error}</div>}
      <button className="button secondary" type="button" disabled={saving} onClick={() => void upload()}>{saving ? "Uploading…" : replaceDocumentId ? "Upload new version" : "Upload document"}</button>
    </div>}
    <p className="compliance-note">Uploaded documents are stored privately. Malware scanning is not currently available; upload only files from trusted sources.</p>
  </section>;
}

function DocumentList({ projectId, documents }: { projectId: string; documents: ProjectDocument[] }) {
  const [error, setError] = useState("");
  const download = async (document: ProjectDocument, versionId: string) => {
    setError("");
    try {
      const result = await api.downloadProjectDocument(projectId, document.id, versionId);
      const url = URL.createObjectURL(result.blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = result.filename;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The document could not be downloaded.");
    }
  };
  return <div className="document-list">
    {documents.map((document) => <article className="document-item" key={document.id}>
      <div><strong>{document.documentName}</strong><small>{documentTypeLabels[document.documentType] || document.documentType}</small></div>
      <div className="version-list">{(document.versions || (document.currentVersion ? [document.currentVersion] : [])).map((version) =>
        <button key={version.id} className="text-button" type="button" onClick={() => void download(document, version.id)}>
          v{version.versionNumber} · {version.originalFilename} · {formatBytes(version.fileSize)}
        </button>
      )}</div>
    </article>)}
    {error && <div className="alert error">{error}</div>}
  </div>;
}

export function ProjectDetailsPage({ authority = false }: { authority?: boolean }) {
  const { id } = useParams();
  const queryClient = useQueryClient();
  const { data: user } = useQuery({ queryKey: ["me"], queryFn: api.me });
  const [error, setError] = useState("");
  const [observation, setObservation] = useState("");
  const [requestMessage, setRequestMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const projectQuery = useQuery({ queryKey: ["project", id], queryFn: () => api.project(id!), retry: false });
  const historyQuery = useQuery({ queryKey: ["project-history", id], queryFn: () => api.projectHistory(id!), retry: false });
  const project = projectQuery.data;
  const canReview = Boolean(user?.permissions.includes("projects.review"));
  const canRequestInformation = Boolean(user?.permissions.includes("projects.request_information"));

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["project", id] }),
      queryClient.invalidateQueries({ queryKey: ["project-history", id] }),
      queryClient.invalidateQueries({ queryKey: ["projects"] })
    ]);
  };
  const runAction = async (action: () => Promise<unknown>) => {
    setError("");
    setBusy(true);
    try {
      await action();
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The action could not be completed.");
    } finally {
      setBusy(false);
    }
  };

  if (projectQuery.isLoading) return <div className="page-state">Loading project…</div>;
  if (projectQuery.isError || !project) return <div className="alert error">Unable to load this project. {projectQuery.error?.message}</div>;

  const canWithdraw = user?.permissions.includes("projects.withdraw") &&
    project.status !== "WITHDRAWN" && project.status !== "UNDER_REVIEW";
  const openRequest = project.reviewRequests.find((request) => request.status === "OPEN");
  const history = historyQuery.data?.activities ?? project.activities;

  return <div>
    <div className="page-heading project-detail-heading">
      <div><p className="eyebrow">{project.reference}</p><h1>{project.name}</h1><p className="muted">{project.siteAddress}, {[project.ward, project.subCounty, project.county].filter(Boolean).join(", ")}</p></div>
      <ProjectStatusPill status={project.status} />
    </div>
    {error && <div className="alert error">{error}</div>}
    <div className="detail-layout">
      <div className="detail-main">
        {openRequest && <section className="panel review-callout"><h2>Information requested</h2><p>{openRequest.message}</p><small>Requested {new Date(openRequest.createdAt).toLocaleString()}</small>
          {!authority && <div><Link className="button primary" to={`/projects/${project.id}/edit`}>Respond and resubmit</Link></div>}
        </section>}
        {authority && canReview && (project.status === "SUBMITTED" || project.status === "RESUBMITTED") ? <section className="panel">
          <h2>Administrative review</h2>
          <p>Review submitted information for administrative completeness. This is not a statutory approval or safety certification.</p>
          <button className="button primary" type="button" disabled={busy} onClick={() => void runAction(() => api.startProjectReview(project.id))}>Start review</button>
        </section> : null}
        {authority && canReview && project.status === "UNDER_REVIEW" && <section className="panel">
          <h2>Record review outcome</h2>
          <form className="form" onSubmit={(event) => { event.preventDefault(); void runAction(async () => { await api.addProjectObservation(project.id, observation); setObservation(""); }); }}>
            <label>Administrative observation<textarea required minLength={5} maxLength={4000} rows={3} value={observation} onChange={(event) => setObservation(event.target.value)} /></label>
            <button className="button secondary" disabled={busy || observation.trim().length < 5}>Record observation</button>
          </form>
          {canRequestInformation && <form className="form review-request-form" onSubmit={(event) => { event.preventDefault(); void runAction(async () => { await api.requestProjectInformation(project.id, requestMessage); setRequestMessage(""); }); }}>
              <label>Request information from developer<textarea required minLength={10} maxLength={4000} rows={3} value={requestMessage} onChange={(event) => setRequestMessage(event.target.value)} placeholder="Specify the information or clarification needed." /></label>
              <button className="button primary" disabled={busy || requestMessage.trim().length < 10}>Request information</button>
            </form>}
        </section>}
        <section className="panel">
          <div className="panel-heading"><div><h2>Project information</h2><p>Submitted details and project context.</p></div>
            {!authority && (project.status === "DRAFT" || project.status === "INFORMATION_REQUESTED") && <Link className="button secondary" to={`/projects/${project.id}/edit`}>Edit details</Link>}
          </div>
          <dl className="detail-grid">
            <div><dt>Project type</dt><dd>{project.projectType}</dd></div><div><dt>Construction type</dt><dd>{project.constructionType}</dd></div>
            <div><dt>Intended use</dt><dd>{project.intendedUse}</dd></div><div><dt>Construction status</dt><dd>{project.constructionStatus.replaceAll("_", " ")}</dd></div>
            <div><dt>Parcel number</dt><dd>{project.parcelNumber || "Not provided"}</dd></div><div><dt>Number of floors</dt><dd>{project.numberOfFloors ?? "Not provided"}</dd></div>
            <div><dt>Estimated start</dt><dd>{project.estimatedStartDate ? new Date(project.estimatedStartDate).toLocaleDateString() : "Not provided"}</dd></div>
            <div><dt>Estimated completion</dt><dd>{project.estimatedCompletionDate ? new Date(project.estimatedCompletionDate).toLocaleDateString() : "Not provided"}</dd></div>
            <div><dt>Developer</dt><dd>{project.developer.firstName} {project.developer.lastName}<br />{project.developer.email}</dd></div>
            <div><dt>Organization</dt><dd>{project.developerOrganization || "Not provided"}</dd></div>
          </dl>
          {project.description && <div className="description-block"><h3>Description</h3><p>{project.description}</p></div>}
        </section>
        {project.members.length > 0 && <section className="panel"><h2>Project team</h2><div className="team-list">{project.members.map((member) => <div key={member.id || member.fullName}>
          <strong>{member.fullName}</strong><span>{member.professionalRole}{member.organizationName ? ` · ${member.organizationName}` : ""}</span>
          {member.registrationNumber && <small>Registration: {member.registrationNumber}</small>}
        </div>)}</div></section>}
        <section className="panel"><h2>Supporting documents</h2>{project.documents.length === 0 ? <p className="muted">No supporting documents uploaded.</p> : <DocumentList projectId={project.id} documents={project.documents} />}</section>
        <section className="panel"><h2>Project history</h2>
          {historyQuery.isError && <p className="muted">Detailed history could not be loaded.</p>}
          {history.length === 0 ? <p className="muted">No activity recorded.</p> : <ol className="timeline">{history.map((item) => <li key={item.id}>
            <span className="timeline-dot" /><div><strong>{item.message}</strong><small>{item.actor ? `${item.actor.firstName} ${item.actor.lastName} · ` : ""}{new Date(item.createdAt).toLocaleString()}</small></div>
          </li>)}</ol>}
        </section>
      </div>
      <aside className="detail-side">
        <section className="panel"><h2>Project record</h2><dl className="side-meta">
          <div><dt>Reference</dt><dd>{project.reference}</dd></div><div><dt>Created</dt><dd>{new Date(project.createdAt).toLocaleDateString()}</dd></div>
          <div><dt>Last updated</dt><dd>{new Date(project.updatedAt).toLocaleDateString()}</dd></div><div><dt>Submitted</dt><dd>{project.submittedAt ? new Date(project.submittedAt).toLocaleDateString() : "Not submitted"}</dd></div>
        </dl></section>
        {!authority && canWithdraw && <button className="button danger-button" type="button" onClick={() => {
          const reason = window.prompt("Why are you withdrawing this project? (At least 5 characters)");
          if (reason && reason.trim().length >= 5) void runAction(() => api.withdrawProject(project.id, reason.trim()));
          else if (reason !== null) setError("A withdrawal reason of at least 5 characters is required.");
        }}>Withdraw project</button>}
        <p className="compliance-note">BuildSafe records administrative workflow and documentation. It does not issue building permits or certify structural safety.</p>
      </aside>
    </div>
  </div>;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
