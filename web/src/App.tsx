import { useEffect, useMemo, useRef, useState } from "react";
import {
	Bookmark,
	Clapperboard,
	Film,
	Search,
	Sparkles,
	X,
} from "lucide-react";
import type { Movie, MovieSearchSuccess } from "../../src/movies/types.ts";
import { fetchMovies } from "./api.ts";
import { Chat } from "./components/Chat.tsx";
import { MovieCard } from "./components/MovieCard.tsx";
import { MovieDialog } from "./components/MovieDialog.tsx";
import { Pagination } from "./components/Pagination.tsx";
import { SearchBar, type SearchDraft } from "./components/SearchBar.tsx";

type Tab = "search" | "chat" | "saved";
interface SearchParams {
	query: string;
	year?: number;
	page: number;
}
const quickSearches = ["Dune", "Inception", "Interstellar", "Perfect Days"];
const savedKey = "movie-agent.saved.v1";
const number = new Intl.NumberFormat("en-US");

function initialSearch(): SearchParams | null {
	const params = new URLSearchParams(location.search);
	const query = params.get("query")?.trim();
	if (!query) return null;
	const page = Number(params.get("page") ?? 1);
	const year = Number(params.get("year"));
	return {
		query: query.slice(0, 200),
		page: Number.isInteger(page) && page >= 1 && page <= 500 ? page : 1,
		...(Number.isInteger(year) && year >= 1800 && year <= 9999 ? { year } : {}),
	};
}

function loadSaved(): Movie[] {
	try {
		const data: unknown = JSON.parse(localStorage.getItem(savedKey) ?? "[]");
		if (!Array.isArray(data)) return [];
		return data.filter(
			(movie): movie is Movie =>
				movie &&
				typeof movie.id === "number" &&
				typeof movie.title === "string" &&
				typeof movie.originalTitle === "string" &&
				typeof movie.overview === "string" &&
				typeof movie.rating === "number" &&
				typeof movie.voteCount === "number" &&
				typeof movie.url === "string" &&
				movie.url.startsWith("https://www.themoviedb.org/movie/") &&
				(movie.posterUrl === null ||
					(typeof movie.posterUrl === "string" &&
						movie.posterUrl.startsWith("https://image.tmdb.org/"))) &&
				(movie.year === null || typeof movie.year === "number"),
		);
	} catch {
		return [];
	}
}

function Skeletons() {
	return (
		<div className="movie-grid" aria-label="Loading movies" aria-busy="true">
			{Array.from({ length: 6 }, (_, index) => (
				<div className="skeleton-card" key={index}>
					<div />
					<span />
					<span />
				</div>
			))}
		</div>
	);
}

export function App() {
	const [params, setParams] = useState<SearchParams | null>(initialSearch);
	const [tab, setTab] = useState<Tab>(() => {
		if (params) return "search";
		const view = new URLSearchParams(location.search).get("view");
		return view === "search" || view === "saved" ? view : "chat";
	});
	const [draft, setDraft] = useState<SearchDraft>(() => ({
		query: params?.query ?? "",
		year: params?.year ? String(params.year) : "",
	}));
	const [result, setResult] = useState<MovieSearchSuccess | null>(null);
	const [featured, setFeatured] = useState<Movie[]>([]);
	const [loading, setLoading] = useState(false);
	const [featuredLoading, setFeaturedLoading] = useState(true);
	const [searchError, setSearchError] = useState("");
	const [featuredError, setFeaturedError] = useState("");
	const [reload, setReload] = useState(0);
	const [saved, setSaved] = useState<Movie[]>(loadSaved);
	const [persistent, setPersistent] = useState(true);
	const [selected, setSelected] = useState<Movie | null>(null);
	const resultsHeading = useRef<HTMLDivElement>(null);
	const savedIds = useMemo(
		() => new Set(saved.map((movie) => movie.id)),
		[saved],
	);

	useEffect(() => {
		try {
			localStorage.setItem(savedKey, JSON.stringify(saved));
		} catch {
			setPersistent(false);
		}
	}, [saved]);
	useEffect(() => {
		if (tab !== "search" || params) return;
		const abort = new AbortController();
		setFeaturedLoading(true);
		setFeaturedError("");
		void fetchMovies("/api/featured", abort.signal)
			.then((data) => setFeatured(data.movies))
			.catch((error: Error) => {
				if (!abort.signal.aborted) setFeaturedError(error.message);
			})
			.finally(() => {
				if (!abort.signal.aborted) setFeaturedLoading(false);
			});
		return () => abort.abort();
	}, [tab, params, reload]);
	useEffect(() => {
		if (!params) {
			setResult(null);
			setSearchError("");
			setLoading(false);
			return;
		}
		const abort = new AbortController();
		const query = new URLSearchParams({
			query: params.query,
			page: String(params.page),
		});
		if (params.year) query.set("year", String(params.year));
		setLoading(true);
		setSearchError("");
		setResult(null);
		void fetchMovies(`/api/search?${query}`, abort.signal)
			.then(setResult)
			.catch((error: Error) => {
				if (!abort.signal.aborted) setSearchError(error.message);
			})
			.finally(() => {
				if (!abort.signal.aborted) setLoading(false);
			});
		return () => abort.abort();
	}, [params, reload]);
	useEffect(() => {
		document.title =
			tab === "chat"
				? "Movie Agent — Chat"
				: tab === "saved"
					? "Saved movies — Movie Agent"
					: params
						? `${params.query} — Movie Agent`
						: "Movie Agent — Find your next movie";
	}, [params, tab]);

	function navigate(next: Tab) {
		setTab(next);
		const query = new URLSearchParams();
		if (next === "search" && params) {
			query.set("query", params.query);
			if (params.year) query.set("year", String(params.year));
			if (params.page > 1) query.set("page", String(params.page));
		} else if (next !== "chat") query.set("view", next);
		history.replaceState(
			null,
			"",
			location.pathname + (query.size ? `?${query}` : ""),
		);
	}

	function search(query: string, year?: number, page = 1) {
		const value = query.trim();
		if (!value) return;
		setDraft({ query: value, year: year ? String(year) : "" });
		setParams({ query: value, year, page });
		setTab("search");
		const url = new URL(location.href);
		url.search = new URLSearchParams({
			query: value,
			...(year ? { year: String(year) } : {}),
			...(page > 1 ? { page: String(page) } : {}),
		}).toString();
		history.replaceState(null, "", url);
	}
	function clearSearch() {
		setParams(null);
		setDraft({ query: "", year: "" });
		history.replaceState(null, "", `${location.pathname}?view=search`);
	}
	function toggle(movie: Movie) {
		setSaved((previous) =>
			previous.some((item) => item.id === movie.id)
				? previous.filter((item) => item.id !== movie.id)
				: [movie, ...previous],
		);
	}
	function cards(movies: Movie[]) {
		return (
			<div className="movie-grid">
				{movies.map((movie) => (
					<MovieCard
						key={movie.id}
						movie={movie}
						saved={savedIds.has(movie.id)}
						onToggle={toggle}
						onOpen={setSelected}
					/>
				))}
			</div>
		);
	}
	const hero = featured[0];
	const SearchHeading = params ? "h1" : "h2";

	return (
		<>
			<a className="skip-link" href="#main">
				Skip to content
			</a>
			<header className="site-header">
				<div className="site-header__inner">
					<button
						className="brand"
						aria-label="Movie Agent — Home"
						onClick={() => navigate("chat")}
					>
						{/* <span className="brand__mark">
							<Clapperboard size={23} strokeWidth={1.8} />
						</span> */}
						<span>
							movie<span className="brand__light">agent</span>
							<span className="brand__dot">.</span>
						</span>
					</button>
					<nav className="main-nav" aria-label="Main navigation">
						<button
							className={tab === "chat" ? "is-active" : ""}
							onClick={() => navigate("chat")}
							aria-current={tab === "chat" ? "page" : undefined}
						>
							<Sparkles size={17} />
							Chat
						</button>
						<button
							className={tab === "search" ? "is-active" : ""}
							onClick={() => navigate("search")}
							aria-current={tab === "search" ? "page" : undefined}
						>
							<Search size={17} />
							Search movies
						</button>
						<button
							className={`saved-nav${tab === "saved" ? " is-active" : ""}`}
							onClick={() => navigate("saved")}
							aria-current={tab === "saved" ? "page" : undefined}
						>
							<Bookmark size={17} />
							Saved
							{saved.length > 0 && (
								<span className="saved-count">{saved.length}</span>
							)}
						</button>
					</nav>
				</div>
			</header>

			<main className="main container" id="main">
				{tab === "search" && (
					<>
						{!params && (
							<section className="hero" aria-labelledby="hero-heading">
								{/* {hero?.backdropUrl && (
									<img
										className="hero__backdrop"
										src={hero.backdropUrl}
										alt=""
									/>
								)} */}
								<div className="hero__shade" />
								<div className="hero__content">
									<span className="hero__eyebrow">
										<span />
										YOUR PERSONAL MOVIE SPACE
									</span>
									<h1 id="hero-heading">
										Great movies
										<br />
										start <em>here.</em>
									</h1>
									<p>
										Find familiar titles. Discover new stories.
										<br className="desktop-break" /> Save the films you want to
										see.
									</p>
									<button
										className="hero__assistant"
										onClick={() => navigate("chat")}
									>
										<Sparkles size={17} />
										Find it with your movie assistant
									</button>
								</div>
								{hero && (
									<button
										className="hero__film"
										onClick={() => setSelected(hero)}
									>
										<span>IN THE SPOTLIGHT</span>
										<strong>{hero.title}</strong>
										<span>
											{hero.year} <span className="hero__separator">/</span>{" "}
											About the film
										</span>
									</button>
								)}
							</section>
						)}

						<section
							className={`search-section${params ? " search-section--results" : ""}`}
							aria-labelledby="search-heading"
						>
							<div className="search-section__heading">
								<SearchHeading id="search-heading">
									{params ? "Find your next story." : "What's on tonight?"}
								</SearchHeading>
								<p>Start with a title. Add a year if you remember it.</p>
							</div>
							<SearchBar
								value={draft}
								onChange={setDraft}
								busy={loading}
								onSubmit={() =>
									search(
										draft.query,
										draft.year ? Number(draft.year) : undefined,
									)
								}
							/>
							{!params && (
								<div className="quick-searches">
									<span>Try:</span>
									{quickSearches.map((query) => (
										<button key={query} onClick={() => search(query)}>
											{query}
										</button>
									))}
								</div>
							)}
						</section>

						<section className="catalog" aria-labelledby="catalog-heading">
							<div className="section-heading" ref={resultsHeading}>
								<div>
									<span className="eyebrow">
										{params ? "YOUR SEARCH" : "FOR YOUR NEXT MOVIE NIGHT"}
									</span>
									<h2 id="catalog-heading">
										{params
											? `Results for “${params.query}”`
											: "Worth watching"}
									</h2>
								</div>
								{params ? (
									<div className="results-tools">
										{result && (
											<span>Found: {number.format(result.totalResults)}</span>
										)}
										<button className="text-button" onClick={clearSearch}>
											<X size={15} />
											Clear search
										</button>
									</div>
								) : (
									<span className="section-heading__note">
										Different stories. Great cinema.
									</span>
								)}
							</div>
							{params ? (
								<>
									{loading ? (
										<Skeletons />
									) : searchError ? (
										<div className="empty-state" role="alert">
											<Film size={34} />
											<h3>Something went wrong</h3>
											<p>{searchError}</p>
											<button
												className="button button--secondary"
												onClick={() => setReload((value) => value + 1)}
											>
												Try again
											</button>
										</div>
									) : (
										result &&
										(result.movies.length ? (
											<>
												{cards(result.movies)}
												<Pagination
													page={result.page}
													totalPages={result.totalPages}
													onChange={(page) => {
														search(params.query, params.year, page);
														resultsHeading.current?.scrollIntoView({
															behavior: "smooth",
															block: "start",
														});
													}}
												/>
											</>
										) : (
											<div className="empty-state">
												<Search size={36} />
												<h3>No movies found</h3>
												<p>
													Check the title or try searching without a year.
													<br />
													You can also try the original title.
												</p>
												<button
													className="button button--secondary"
													onClick={clearSearch}
												>
													Start a new search
												</button>
											</div>
										))
									)}
								</>
							) : featuredLoading ? (
								<Skeletons />
							) : featuredError ? (
								<div className="empty-state" role="alert">
									<Film size={34} />
									<h3>Could not load the selection</h3>
									<p>{featuredError}</p>
									<button
										className="button button--secondary"
										onClick={() => setReload((value) => value + 1)}
									>
										Try again
									</button>
								</div>
							) : featured.length ? (
								cards(featured)
							) : (
								<div className="empty-state">
									<Film size={34} />
									<h3>Let's start with your pick</h3>
									<p>Enter a movie title in the search above.</p>
								</div>
							)}
						</section>
					</>
				)}

				<div hidden={tab !== "chat"}>
					<Chat
						savedIds={savedIds}
						onToggle={toggle}
						onOpen={setSelected}
						onSearch={() => navigate("search")}
					/>
				</div>

				{tab === "saved" && (
					<section className="saved-page" aria-labelledby="saved-heading">
						<div className="section-heading">
							<div>
								<span className="eyebrow">YOUR COLLECTION</span>
								<h1 id="saved-heading">Saved for movie night</h1>
								<p>The films you want to come back to.</p>
							</div>
							<span className="collection-count">{saved.length} saved</span>
						</div>
						{!persistent && (
							<p className="storage-notice">
								Your browser cannot save this list. It will be available until
								you reload the page.
							</p>
						)}
						{saved.length ? (
							cards(saved)
						) : (
							<div className="empty-state empty-state--saved">
								<span className="empty-state__icon">
									<Bookmark size={33} strokeWidth={1.4} />
								</span>
								<h2>Your next movie night starts here</h2>
								<p>
									Bookmark a movie
									<br />
									to keep it for another night.
								</p>
								<button
									className="button button--primary"
									onClick={() => navigate("search")}
								>
									<Search size={17} />
									Find a movie
								</button>
							</div>
						)}
					</section>
				)}
			</main>

			<footer className="site-footer container">
				<div className="tmdb-credit">
					<p>
						Data and posters:{" "}
						<a
							href="https://www.themoviedb.org"
							target="_blank"
							rel="noreferrer"
						>
							TMDB
						</a>
					</p>
					<p>
						This product uses the TMDB API but is not endorsed or certified by
						TMDB.
					</p>
				</div>
			</footer>
			{selected && (
				<MovieDialog
					key={selected.id}
					movie={selected}
					saved={savedIds.has(selected.id)}
					onToggle={toggle}
					onClose={() => setSelected(null)}
				/>
			)}
		</>
	);
}
