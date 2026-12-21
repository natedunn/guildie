import { api } from "@convex/_generated/api";
import { useAuthActions } from "@convex-dev/auth/react";
import { convexQuery } from "@convex-dev/react-query";
import {
	AiChat02Icon,
	ComputerIcon,
	Database01Icon,
	Logout03Icon,
	PuzzleIcon,
	SparklesIcon,
	UserGroupIcon,
	UserIcon,
	ViewOffIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, redirect, useNavigate, useRouter } from "@tanstack/react-router";
import { PageHeader } from "@/components/page-header";
import { PageTab, PageTabs } from "@/components/page-tabs";
import { isAuthReturn } from "@/lib/auth-return";
import { desktop } from "@/lib/desktop";

// Settings layout: sticky grouped sidebar on wide panes (@3xl+), horizontal
// scrollable tabs on narrow panes and phones. Keeps each settings page short
// and focused instead of one long vertical scroll.

type SettingsNavItem = {
	to:
		| "/settings"
		| "/settings/privacy"
		| "/settings/guilds"
		| "/settings/data"
		| "/settings/addon"
		| "/settings/app"
		| "/settings/ai"
		| "/settings/experimental";
	label: string;
	shortLabel?: string;
	icon: IconSvgElement;
	exact?: boolean;
};

const NAV_GROUPS: { title: string; items: SettingsNavItem[] }[] = [
	{
		title: "Account",
		items: [
			{ to: "/settings", label: "Characters", icon: UserIcon, exact: true },
			{ to: "/settings/privacy", label: "Privacy", icon: ViewOffIcon, exact: true },
			{ to: "/settings/guilds", label: "Guilds", icon: UserGroupIcon, exact: true },
			{ to: "/settings/data", label: "Data & account", shortLabel: "Data", icon: Database01Icon, exact: true },
		],
	},
	{
		title: "Desktop & game",
		items: [
			{ to: "/settings/addon", label: "Addon", icon: PuzzleIcon, exact: true },
			{ to: "/settings/app", label: "Windows app", shortLabel: "App", icon: ComputerIcon, exact: false },
		],
	},
	{
		title: "Features",
		items: [
			{ to: "/settings/ai", label: "AI apps", icon: AiChat02Icon, exact: true },
			{ to: "/settings/experimental", label: "Experimental", icon: SparklesIcon, exact: true },
		],
	},
];

const ALL_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

export const Route = createFileRoute("/settings")({
	beforeLoad: ({ context, location }) => {
		// Not while a sign-in is finishing on this page (see isAuthReturn).
		if (!context.token && !isAuthReturn(location.searchStr)) throw redirect({ to: "/sign-in" });
	},
	head: () => ({ meta: [{ title: "Settings · Guildie" }] }),
	component: SettingsLayout,
});

function SettingsLayout() {
	const { data: viewer } = useSuspenseQuery(convexQuery(api.users.viewer, {}));
	if (!viewer) return null;
	return (
		<div className="@container flex min-h-full flex-col">
			<PageHeader
				title="Settings"
				description={
					<>
						<span className="text-foreground">{viewer.battletag ?? viewer.name}</span>
						{viewer.guilds.length > 0 && " · "}
						{viewer.guilds.map((g, i) => (
							<span key={g._id}>
								{i > 0 && ", "}
								<Link
									to="/g/$region/$slug"
									params={{ region: g.region, slug: g.slug }}
									className="text-foreground underline-offset-4 hover:underline"
								>
									{g.name}
								</Link>
							</span>
						))}
					</>
				}
				className="pb-0 @3xl:pb-5"
			>
				{/* Narrow panes and phones: compact horizontal tabs under the header. */}
				<div className="mt-4 -mx-4 overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6 @3xl:hidden">
					<PageTabs className="w-max min-w-full">
						{ALL_ITEMS.map((item) => (
							<PageTab key={item.to} to={item.to} activeOptions={{ exact: item.exact ?? true, includeSearch: false }}>
								{item.shortLabel ?? item.label}
							</PageTab>
						))}
					</PageTabs>
				</div>
			</PageHeader>

			<div className="pt-6 @3xl:grid @3xl:grid-cols-[12.5rem_minmax(0,1fr)] @3xl:items-start @3xl:gap-10 @3xl:border-t @3xl:border-border">
				{/* Wide panes: sticky grouped settings nav alongside the content column. */}
				<aside className="sticky top-4 hidden text-[0.8125rem] @3xl:block">
					<nav aria-label="Settings sections" className="space-y-5">
						{NAV_GROUPS.map((group) => (
							<div key={group.title}>
								<div className="px-2 pb-1 text-xs font-medium text-muted-foreground">{group.title}</div>
								<div className="space-y-px">
									{group.items.map((item) => (
										<Link
											key={item.to}
											to={item.to}
											activeOptions={{ exact: item.exact ?? true, includeSearch: false }}
											className="nav-item"
										>
											<HugeiconsIcon icon={item.icon} size={15} strokeWidth={1.75} />
											{item.label}
										</Link>
									))}
								</div>
							</div>
						))}
					</nav>
					<div className="mt-5 border-t border-border pt-3">
						<SidebarSignOut />
					</div>
				</aside>

				<div className="min-w-0 max-w-2xl pb-16">
					<Outlet />
				</div>
			</div>
		</div>
	);
}

function SidebarSignOut() {
	const { signOut } = useAuthActions();
	const router = useRouter();
	const navigate = useNavigate();
	return (
		<button
			type="button"
			className="nav-item w-full text-left"
			onClick={async () => {
				await signOut();
				await desktop()
					?.signOut()
					.catch(() => {});
				await router.invalidate();
				await navigate({ to: "/" });
			}}
		>
			<HugeiconsIcon icon={Logout03Icon} size={15} strokeWidth={1.75} />
			Sign out
		</button>
	);
}
