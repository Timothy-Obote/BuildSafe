import { useState } from "react";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, LayoutDashboard, LogOut, ShieldCheck, Users, UserRound, ClipboardList, Menu, X, FileText } from "lucide-react";
import { api } from "./services/api";
import { ProjectDetailsPage, ProjectFormPage, ProjectListPage } from "./ProjectPages";

const queryClient = new QueryClient();

function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { data: user } = useQuery({ queryKey: ["me"], queryFn: api.me });
  const isAdmin = user?.roles?.includes("SUPER_ADMIN");
  const logout = async () => { await api.logout(); queryClient.clear(); navigate("/login"); };
  const nav = [
    { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard, show: true },
    { label: "My projects", to: "/projects", icon: FileText, show: user?.permissions?.includes("projects.read.own") },
    { label: "Project reviews", to: "/authority/projects", icon: ClipboardList, show: user?.permissions?.includes("projects.read.all") },
    { label: "User management", to: "/users", icon: Users, show: isAdmin || user?.permissions?.includes("users.read") },
    { label: "My profile", to: "/profile", icon: UserRound, show: true }
  ];
  return (
    <div className="app-shell">
      <aside className={open ? "sidebar open" : "sidebar"}>
        <button className="sidebar-close" onClick={() => setOpen(false)} aria-label="Close navigation"><X size={20} /></button>
        <div className="brand"><div className="brand-mark"><Building2 /></div><div><strong>BuildSafe</strong><small>Compliance Platform</small></div></div>
        <nav>{nav.filter((item) => item.show).map((item) => <button key={item.to} className={pathname === item.to ? "nav-link active" : "nav-link"} onClick={() => { navigate(item.to); setOpen(false); }}><item.icon size={18} />{item.label}</button>)}</nav>
        <button className="nav-link logout" onClick={logout}><LogOut size={18} />Sign out</button>
      </aside>
      {open && <button className="backdrop" aria-label="Close navigation" onClick={() => setOpen(false)} />}
      <main className="main">
        <header className="topbar">
          <button className="menu-button" onClick={() => setOpen(true)} aria-label="Open navigation"><Menu /></button>
          <div className="breadcrumbs">BuildSafe <span>/</span> <strong>{pathname.replace("/", "") || "dashboard"}</strong></div>
          <div className="profile-chip"><div className="avatar">{user?.firstName?.[0]}{user?.lastName?.[0]}</div><div><strong>{user?.firstName} {user?.lastName}</strong><small>{user?.roles?.[0]}</small></div></div>
        </header>
        <div className="content">{children}</div>
      </main>
    </div>
  );
}

function Protected({ children }: { children: React.ReactNode }) {
  const me = useQuery({ queryKey: ["me"], queryFn: api.me, retry: false });
  if (me.isLoading) return <div className="page-state">Loading BuildSafe…</div>;
  if (me.isError) return <Navigate to="/login" replace />;
  return <Shell>{children}</Shell>;
}

function RequirePermission({ permission, children }: { permission: string; children: React.ReactNode }) {
  const { data: user } = useQuery({ queryKey: ["me"], queryFn: api.me });
  if (!user?.permissions.includes(permission)) return <Navigate to="/unauthorized" replace />;
  return <>{children}</>;
}

const loginSchema = z.object({ email: z.string().email("Enter a valid email"), password: z.string().min(1, "Password is required") });

function Login() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const form = useForm({ resolver: zodResolver(loginSchema) });
  const submit = form.handleSubmit(async (values) => {
    setError("");
    try { await api.login(values.email, values.password); queryClient.clear(); navigate("/dashboard"); } catch (caught) { setError(caught instanceof Error ? caught.message : "Login failed"); }
  });
  return <AuthCard title="Welcome back" subtitle="Sign in to your BuildSafe account">
    <form onSubmit={submit} className="form">
      {error && <div className="alert error">{error}</div>}
      <label>Email address<input type="email" placeholder="name@example.com" {...form.register("email")} /></label>
      {form.formState.errors.email && <small className="field-error">{form.formState.errors.email.message}</small>}
      <label>Password<input type="password" placeholder="Enter your password" {...form.register("password")} /></label>
      {form.formState.errors.password && <small className="field-error">{form.formState.errors.password.message}</small>}
      <button className="button primary" type="submit" disabled={form.formState.isSubmitting}>Sign in</button>
    </form>
    <div className="auth-links"><button onClick={() => navigate("/forgot-password")}>Forgot password?</button><button onClick={() => navigate("/register")}>Create account</button></div>
  </AuthCard>;
}

function Register() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const schema = z.object({ firstName: z.string().min(1), lastName: z.string().min(1), email: z.string().email(), phoneNumber: z.string().optional(), password: z.string().min(12), accountType: z.enum(["DEVELOPER","CONTRACTOR","PROFESSIONAL","PUBLIC_USER"]) });
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { accountType: "PUBLIC_USER" as const } });
  const submit = form.handleSubmit(async (values) => {
    setError("");
    try { await api.register(values); setSuccess("Account created successfully."); navigate("/dashboard"); } catch (caught) { setError(caught instanceof Error ? caught.message : "Registration failed"); }
  });
  return <AuthCard title="Create an account" subtitle="Register a permitted BuildSafe account">
    <form onSubmit={submit} className="form">
      {error && <div className="alert error">{error}</div>}
      {success && <div className="alert success">{success}</div>}
      <div className="grid-two"><label>First name<input {...form.register("firstName")} /></label><label>Last name<input {...form.register("lastName")} /></label></div>
      <label>Email address<input type="email" {...form.register("email")} /></label>
      <label>Phone number<input {...form.register("phoneNumber")} /></label>
      <label>Account type<select {...form.register("accountType")}><option value="PUBLIC_USER">Public user</option><option value="DEVELOPER">Developer</option><option value="CONTRACTOR">Contractor</option><option value="PROFESSIONAL">Construction professional</option></select></label>
      <label>Password<input type="password" {...form.register("password")} /></label>
      <button className="button primary" type="submit" disabled={form.formState.isSubmitting}>Create account</button>
    </form>
  </AuthCard>;
}

function ForgotPassword() {
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");
  return <AuthCard title="Reset your password" subtitle="Request a secure password reset"><form className="form" onSubmit={async (event) => { event.preventDefault(); await api.forgotPassword(email); setMessage("If the account exists, reset instructions have been prepared."); }}><label>Email address<input type="email" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>{message && <div className="alert success">{message}</div>}<button className="button primary">Send reset request</button></form></AuthCard>;
}

function ResetPassword() {
  const location = useLocation();
  const token = new URLSearchParams(location.search).get("token") || "";
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  return <AuthCard title="Choose a new password" subtitle="Set a strong password for your account"><form className="form" onSubmit={async (event) => { event.preventDefault(); try { await api.resetPassword(token, password); setMessage("Password reset completed."); } catch (caught) { setError(caught instanceof Error ? caught.message : "Reset failed"); } }}><label>New password<input type="password" minLength={12} value={password} onChange={(event) => setPassword(event.target.value)} /></label>{error && <div className="alert error">{error}</div>}<button className="button primary">Reset password</button>{message && <div className="alert success">{message}</div>}</form></AuthCard>;
}

function AuthCard({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return <div className="auth-page"><div className="auth-brand"><div className="brand-mark"><Building2 /></div><strong>BuildSafe</strong></div><div className="auth-card"><h1>{title}</h1><p>{subtitle}</p>{children}</div></div>;
}

function Dashboard() {
  const { data: user, isLoading } = useQuery({ queryKey: ["me"], queryFn: api.me });
  const navigate = useNavigate();
  if (isLoading) return <div className="page-state">Loading dashboard…</div>;
  const role = user?.roles?.[0] || "PUBLIC_USER";
  const title = role === "SUPER_ADMIN" ? "Super administrator" : role === "INSPECTOR" || role === "INSPECTION_SUPERVISOR" ? "Inspector" : role === "DEVELOPER" || role === "CONTRACTOR" || role === "PROFESSIONAL" ? "Developer" : "Authority";
  const cards = role === "SUPER_ADMIN"
    ? [{ label: "User management", text: "Manage accounts, roles and account status.", icon: Users, to: "/users" }, { label: "Role & permissions", text: "Database-backed role and permission structure.", icon: ShieldCheck, to: "/users" }, { label: "Audit access", text: "Review append-only system activity.", icon: ClipboardList, to: "/profile" }]
    : user?.permissions.includes("projects.read.own")
      ? [{ label: "My projects", text: "Register projects, manage documents and respond to review requests.", icon: FileText, to: "/projects" }, { label: "Register a project", text: "Create a project draft and submit it for administrative review.", icon: Building2, to: "/projects/new" }, { label: "Profile", text: "View your registered account information.", icon: UserRound, to: "/profile" }]
      : user?.permissions.includes("projects.read.all")
        ? [{ label: "Project reviews", text: "Review project submissions and record administrative observations.", icon: ClipboardList, to: "/authority/projects" }, { label: "Profile", text: "View your registered account information.", icon: UserRound, to: "/profile" }]
    : [{ label: "Account status", text: user?.accountStatus || "ACTIVE", icon: ShieldCheck, to: "/profile" }, { label: "Profile", text: "View your registered account information.", icon: UserRound, to: "/profile" }];
  return <div><div className="page-heading"><div><p className="eyebrow">{title} workspace</p><h1>Good {new Date().getHours() < 12 ? "morning" : "afternoon"}, {user?.firstName}</h1></div></div><div className="dashboard-grid">{cards.map((card) => <button className="dashboard-card" key={card.label} onClick={() => navigate(card.to)}><card.icon /><h3>{card.label}</h3><p>{card.text}</p></button>)}</div><SectionNotice role={role} /></div>;
}

function SectionNotice({ role }: { role: string }) {
  const content = role === "INSPECTOR" || role === "INSPECTION_SUPERVISOR"
    ? { title: "Inspection assignments", text: "Inspection scheduling and evidence workflows are planned for a later milestone." }
    : null;
  return content ? <div className="empty-state"><ClipboardList /><div><h3>{content.title}</h3><p>{content.text}</p></div></div> : null;
}

function UsersPage() {
  const [search, setSearch] = useState("");
  const { data, isLoading, error } = useQuery({ queryKey: ["users", search], queryFn: () => api.users(`?search=${encodeURIComponent(search)}&limit=20`) });
  return <div><div className="page-heading"><div><p className="eyebrow">Administration</p><h1>User management</h1></div></div><div className="toolbar"><input className="search" placeholder="Search users…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>{isLoading ? <div className="page-state">Loading users…</div> : error ? <div className="alert error">Unable to load users.</div> : <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Status</th></tr></thead><tbody>{data.users.map((item: any) => <tr key={item.id}><td>{item.firstName} {item.lastName}</td><td>{item.email}</td><td>{item.roles.join(", ")}</td><td><span className={`status ${item.accountStatus.toLowerCase()}`}>{item.accountStatus}</span></td></tr>)}</tbody></table>{data.users.length === 0 && <div className="empty-state compact">No users match this search.</div>}</div>}</div>;
}

function Profile() {
  const { data: user } = useQuery({ queryKey: ["me"], queryFn: api.me });
  if (!user) return <div className="page-state">Loading profile…</div>;
  return <div><div className="page-heading"><div><p className="eyebrow">Account</p><h1>My profile</h1></div></div><div className="profile-card"><div className="profile-avatar">{user.firstName[0]}{user.lastName[0]}</div><div><h2>{user.firstName} {user.lastName}</h2><p>{user.email}</p><div className="tag-list">{user.roles.map((role: string) => <span key={role}>{role}</span>)}</div></div><span className={`status ${user.accountStatus.toLowerCase()}`}>{user.accountStatus}</span></div></div>;
}

function Unauthorized() {
  return <div className="page-state"><ShieldCheck size={40} /><h1>Unauthorized</h1><p>You do not have permission to access this page.</p><a href="/dashboard" className="button primary">Return to dashboard</a></div>;
}

export default function App() {
  return <QueryClientProvider client={queryClient}><BrowserRouter><Routes>
    <Route path="/login" element={<Login />} />
    <Route path="/register" element={<Register />} />
    <Route path="/forgot-password" element={<ForgotPassword />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/unauthorized" element={<Unauthorized />} />
    <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
    <Route path="/projects" element={<Protected><RequirePermission permission="projects.read.own"><ProjectListPage /></RequirePermission></Protected>} />
    <Route path="/projects/new" element={<Protected><RequirePermission permission="projects.create"><ProjectFormPage /></RequirePermission></Protected>} />
    <Route path="/projects/:id/edit" element={<Protected><RequirePermission permission="projects.update.own"><ProjectFormPage /></RequirePermission></Protected>} />
    <Route path="/projects/:id" element={<Protected><RequirePermission permission="projects.read.own"><ProjectDetailsPage /></RequirePermission></Protected>} />
    <Route path="/authority/projects" element={<Protected><RequirePermission permission="projects.read.all"><ProjectListPage authority /></RequirePermission></Protected>} />
    <Route path="/authority/projects/:id" element={<Protected><RequirePermission permission="projects.read.all"><ProjectDetailsPage authority /></RequirePermission></Protected>} />
    <Route path="/users" element={<Protected><UsersPage /></Protected>} />
    <Route path="/profile" element={<Protected><Profile /></Protected>} />
    <Route path="*" element={<Navigate to="/dashboard" replace />} />
  </Routes></BrowserRouter></QueryClientProvider>;
}
