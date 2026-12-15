import { Link, Outlet, useNavigate } from "react-router";
import { useLogout, useMe } from "../auth.tsx";

export function Layout() {
  const { data: user } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">
          <span className="brand__mark" aria-hidden="true" />
          Team Board
        </Link>
        <div className="topbar__user">
          <span className="avatar" title={user?.email}>
            {user?.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="muted hide-sm">{user?.name}</span>
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => logout.mutate(undefined, { onSuccess: () => navigate("/login") })}
            disabled={logout.isPending}
          >
            Log out
          </button>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
