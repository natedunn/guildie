import { Dialog } from "@base-ui/react/dialog";
import { api } from "@convex/_generated/api";
import { className } from "@convex/shared/wow";
import { convexQuery } from "@convex-dev/react-query";
import { PinIcon, PinOffIcon, StarIcon, ViewIcon, ViewOffSlashIcon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ConvexError } from "convex/values";
import { type ReactNode, useEffect, useState } from "react";
import { ClassText } from "@/components/class-name";
import { SettingsEmpty, SettingsSection } from "@/components/settings-ui";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { startClaim } from "@/lib/claim";
import { desktop, useInDesktopApp } from "@/lib/desktop";
import { ago } from "@/lib/format";

// Settings → Characters: your Battle.net characters, main/sidebar/hide toggles,
// and any unclaimed characters the addon saw.
export const Route = createFileRoute("/settings/")({
	component: CharactersSettings,
});

const LEGACY_HASH_ROUTES = {
	"#privacy": "/settings/privacy",
	"#ai-apps": "/settings/ai",
	"#data": "/settings/data",
} as const;

function CharactersSettings() {
	const { data: viewer } = useSuspenseQuery(convexQuery(api.users.viewer, {}));
	const navigate = useNavigate();
	// Keep older hash links (/settings#privacy, #ai-apps, #data) working.
	useEffect(() => {
		const target = LEGACY_HASH_ROUTES[window.location.hash as keyof typeof LEGACY_HASH_ROUTES];
		if (target) void navigate({ to: target, replace: true });
	}, [navigate]);
	if (!viewer) return null;

	return (
		<div>
			<ClaimCharactersSection viewer={viewer} />
			<UnclaimedCharacters />
		</div>
	);
}

type Viewer = NonNullable<FunctionReturnType<typeof api.users.viewer>>;
type ViewerCharacter = Viewer["characters"][number];

function ClaimCharactersSection({ viewer }: { viewer: Viewer }) {
	const start = useMutation(api.claims.start);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const [inBrowser, setInBrowser] = useState(false);
	const inApp = useInDesktopApp();
	// The claim is a trip to Battle.net, which can't run in the app's window:
	// newer apps open it in the player's browser (/claim/refresh).
	const [canOpen, setCanOpen] = useState(false);
	useEffect(() => setCanOpen(!!desktop()?.refreshCharacters), []);

	const refreshButton =
		inApp && !canOpen ? null : (
			<Button
				variant="outline"
				size="sm"
				disabled={pending}
				onClick={async () => {
					setError(null);
					setPending(true);
					try {
						if (inApp) {
							await desktop()?.refreshCharacters?.();
							setInBrowser(true);
							setPending(false);
						} else await startClaim(start, "/settings");
					} catch (err) {
						setPending(false);
						setError(err instanceof ConvexError ? String(err.data) : "Couldn't start. Try again.");
					}
				}}
			>
				{pending ? "Heading to Battle.net…" : "Refresh characters"}
			</Button>
		);

	return (
		<SettingsSection
			id="characters"
			title="Your characters"
			description="Synced from Battle.net when you sign in. Proves which guild characters are yours."
			action={refreshButton}
		>
			{viewer.characters.length > 0 ? (
				<>
					<div className="surface-card overflow-hidden">
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead>Name</TableHead>
									<TableHead>Class</TableHead>
									<TableHead className="text-right">Level</TableHead>
									<TableHead className="text-right">Region</TableHead>
									<TableHead className="w-0">
										<span className="sr-only">Main, sidebar and hide</span>
									</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{viewer.characters.map((c) => (
									<TableRow key={c._id}>
										<TableCell>
											{c.hidden ? (
												<span className="font-medium opacity-50">
													<ClassText classId={c.classId}>{c.name}</ClassText>
												</span>
											) : (
												<Link
													to="/c/$region/$slug"
													params={{ region: c.region, slug: c.slug }}
													className="font-medium underline-offset-4 hover:underline"
												>
													<ClassText classId={c.classId}>{c.name}</ClassText>
												</Link>
											)}
											{c.hidden && <span className="ml-2 text-xs text-muted-foreground">Hidden</span>}
										</TableCell>
										<TableCell className={c.hidden ? "text-muted-foreground/50" : "text-muted-foreground"}>
											{c.classId ? className(c.classId) : ""}
										</TableCell>
										<TableCell className={`num text-right${c.hidden ? " text-muted-foreground/50" : ""}`}>
											{c.level ?? ""}
										</TableCell>
										<TableCell
											className={c.hidden ? "text-right text-muted-foreground/50" : "text-right text-muted-foreground"}
										>
											{c.region.toUpperCase()}
										</TableCell>
										<TableCell className="py-1">
											<CharacterToggles character={c} />
										</TableCell>
									</TableRow>
								))}
							</TableBody>
						</Table>
					</div>
					<p className="mt-2 text-xs text-muted-foreground">
						Star your main for the roster, pin characters under level 5 to the sidebar, or hide ones you don't play.
					</p>
				</>
			) : (
				<SettingsEmpty>No claimed characters yet. Refresh from Battle.net to link your characters.</SettingsEmpty>
			)}
			{inApp && !canOpen && (
				<p className="mt-2 text-xs text-muted-foreground">
					To add a new character, open guildie.club in your browser and use "Refresh characters".
				</p>
			)}
			{inBrowser && (
				<p className="mt-2 text-xs text-muted-foreground">
					Finish in your browser. Your list updates here once Battle.net shares your characters.
				</p>
			)}
			{error && (
				<p className="mt-2 text-xs text-destructive" role="alert">
					{error}
				</p>
			)}
		</SettingsSection>
	);
}

/** Per character: mark it as my main (one at most), and pin it to the sidebar or take it out. */
function CharacterToggles({ character: c }: { character: ViewerCharacter }) {
	const setMain = useMutation(api.users.setMain);
	const setInSidebar = useMutation(api.users.setInSidebar);
	const key = { region: c.region, slug: c.slug };
	return (
		<div className="flex justify-end gap-0.5">
			<Toggle
				pressed={c.isMain}
				label={c.isMain ? "Your main. Click to unmark" : "Mark as your main"}
				onClick={() => void setMain({ character: c.isMain ? null : key })}
			>
				<HugeiconsIcon
					icon={StarIcon}
					size={15}
					strokeWidth={1.75}
					className={c.isMain ? "fill-current text-highlight" : undefined}
				/>
			</Toggle>
			{!c.hidden && (
				<Toggle
					pressed={c.inSidebar}
					label={c.inSidebar ? "In your sidebar. Click to remove" : "Pin to your sidebar"}
					onClick={() => void setInSidebar({ ...key, shown: !c.inSidebar })}
				>
					<HugeiconsIcon icon={c.inSidebar ? PinIcon : PinOffIcon} size={15} strokeWidth={1.75} />
				</Toggle>
			)}
			{c.canHide && <HideToggle character={c} />}
		</div>
	);
}

/**
 * Take a character off Guildie (asks first), or put it back. While hidden it's
 * on no roster, feed, menu, search or page, its player's included; this list
 * is the one place it still shows.
 */
function HideToggle({ character: c }: { character: ViewerCharacter }) {
	const setHidden = useMutation(api.users.setHidden);
	const [open, setOpen] = useState(false);
	const [pending, setPending] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const key = { region: c.region, slug: c.slug };
	const change = async (hidden: boolean) => {
		setError(null);
		setPending(true);
		try {
			await setHidden({ ...key, hidden });
			setOpen(false);
		} catch (err) {
			setError(err instanceof ConvexError ? String(err.data) : "Couldn't change it. Try again.");
		} finally {
			setPending(false);
		}
	};
	if (c.hidden) {
		return (
			<Toggle pressed label="Hidden from Guildie. Click to show it again" onClick={() => void change(false)}>
				<HugeiconsIcon icon={ViewOffSlashIcon} size={15} strokeWidth={1.75} />
			</Toggle>
		);
	}
	return (
		<>
			<Toggle pressed={false} label="Hide from Guildie" onClick={() => setOpen(true)}>
				<HugeiconsIcon icon={ViewIcon} size={15} strokeWidth={1.75} />
			</Toggle>
			<Dialog.Root open={open} onOpenChange={(next) => !pending && setOpen(next)}>
				<Dialog.Portal>
					<Dialog.Backdrop className="fixed inset-0 z-40 bg-black/50 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
					<Dialog.Popup className="surface-card fixed top-1/2 left-1/2 z-50 w-[min(400px,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 bg-background p-5 text-[0.8125rem] shadow-[var(--popover-shadow)] transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0">
						<Dialog.Title className="text-[15px] font-semibold">Hide {c.name} from Guildie?</Dialog.Title>
						<Dialog.Description className="mt-2 text-pretty text-muted-foreground">
							{c.name} disappears from Guildie for you and your guild (roster, feed, dungeons, crafting, search, and
							personal pages). It keeps syncing in the background, and you can show it again here at any time.
						</Dialog.Description>
						{error && <p className="mt-3 text-destructive">{error}</p>}
						<div className="mt-5 flex justify-end gap-2">
							<Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
								Cancel
							</Button>
							<Button disabled={pending} onClick={() => void change(true)}>
								{pending ? "Hiding…" : "Hide"}
							</Button>
						</div>
					</Dialog.Popup>
				</Dialog.Portal>
			</Dialog.Root>
		</>
	);
}

function Toggle({
	pressed,
	label,
	onClick,
	children,
}: {
	pressed: boolean;
	label: string;
	onClick: () => void;
	children: ReactNode;
}) {
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button
						variant="ghost"
						size="icon-sm"
						aria-pressed={pressed}
						aria-label={label}
						className={pressed ? "text-foreground" : "text-muted-foreground/60"}
						onClick={onClick}
					/>
				}
			>
				{children}
			</TooltipTrigger>
			<TooltipContent>{label}</TooltipContent>
		</Tooltip>
	);
}

/**
 * Characters the addon uploads that aren't claimed (convex/unclaimed.ts): a
 * new one to add by refreshing, or a deleted one to forget so the app stops
 * asking. Shown only while there are any; the app's "not claimed" notice opens it.
 */
function UnclaimedCharacters() {
	const { data } = useQuery(convexQuery(api.unclaimed.mine, {}));
	const forget = useMutation(api.unclaimed.forget);
	const shown = !!data?.length;
	useEffect(() => {
		if (shown && window.location.hash === "#unclaimed") document.getElementById("unclaimed")?.scrollIntoView();
	}, [shown]);
	if (!data?.length) return null;
	return (
		<SettingsSection
			id="unclaimed"
			title="The addon also saw"
			description="Characters played in game that aren't claimed yet. Refresh characters to add new ones, or forget deleted ones."
		>
			<div className="surface-card overflow-hidden">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Name</TableHead>
							<TableHead>Class</TableHead>
							<TableHead className="text-right">Level</TableHead>
							<TableHead>Last played</TableHead>
							<TableHead className="w-0">
								<span className="sr-only">Forget</span>
							</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{data.map((c) => (
							<TableRow key={c.blizzardId}>
								<TableCell className="font-medium">
									<ClassText classId={c.classId}>{c.name}</ClassText>
								</TableCell>
								<TableCell className="text-muted-foreground">{c.classId ? className(c.classId) : ""}</TableCell>
								<TableCell className="num text-right">{c.level ?? ""}</TableCell>
								<TableCell className="text-muted-foreground">{ago(c.lastPlayedAt)}</TableCell>
								<TableCell className="py-1">
									<Button
										variant="ghost"
										size="sm"
										className="text-muted-foreground"
										onClick={() => void forget({ blizzardId: c.blizzardId })}
									>
										Forget
									</Button>
								</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</SettingsSection>
	);
}
