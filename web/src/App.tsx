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
const number = new Intl.NumberFormat("uk-UA");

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
		<div
			className="movie-grid"
			aria-label="Завантажуємо фільми"
			aria-busy="true"
		>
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
	const [tab, setTab] = useState<Tab>("search");
	const [params, setParams] = useState<SearchParams | null>(initialSearch);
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
	}, [reload]);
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
		document.title = params
			? `${params.query} — Movie Agent`
			: "Movie Agent — хороше кіно починається тут";
	}, [params]);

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
		history.replaceState(null, "", location.pathname);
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
				Перейти до вмісту
			</a>
			<header className="site-header">
				<div className="site-header__inner">
					<button
						className="brand"
						aria-label="Movie Agent — на головну"
						onClick={() => {
							setTab("search");
							clearSearch();
						}}
					>
						<span className="brand__mark">
							<Clapperboard size={23} strokeWidth={1.8} />
						</span>
						<span>
							movie<span className="brand__light">agent</span>
							<span className="brand__dot">.</span>
						</span>
					</button>
					<nav className="main-nav" aria-label="Головна навігація">
						<button
							className={tab === "search" ? "is-active" : ""}
							onClick={() => setTab("search")}
							aria-current={tab === "search" ? "page" : undefined}
						>
							<Search size={17} />
							Пошук фільмів
						</button>
						<button
							className={tab === "chat" ? "is-active" : ""}
							onClick={() => setTab("chat")}
							aria-current={tab === "chat" ? "page" : undefined}
						>
							<Sparkles size={17} />
							Кінопомічник
						</button>
						<button
							className={`saved-nav${tab === "saved" ? " is-active" : ""}`}
							onClick={() => setTab("saved")}
							aria-current={tab === "saved" ? "page" : undefined}
						>
							<Bookmark size={17} />
							Збережене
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
								{hero?.backdropUrl && (
									<img
										className="hero__backdrop"
										src={hero.backdropUrl}
										alt=""
									/>
								)}
								<div className="hero__shade" />
								<div className="hero__content">
									<span className="hero__eyebrow">
										<span />
										ВАШ ОСОБИСТИЙ КІНОПРОСТІР
									</span>
									<h1 id="hero-heading">
										Хороше кіно
										<br />
										починається <em>тут.</em>
									</h1>
									<p>
										Знаходьте знайомі назви. Відкривайте нові історії.
										<br className="desktop-break" /> Зберігайте те, що хочеться
										побачити.
									</p>
									<button
										className="hero__assistant"
										onClick={() => setTab("chat")}
									>
										<Sparkles size={17} />
										Знайдемо разом із кінопомічником
									</button>
								</div>
								{hero && (
									<button
										className="hero__film"
										onClick={() => setSelected(hero)}
									>
										<span>ЗАРАЗ У КАДРІ</span>
										<strong>{hero.title}</strong>
										<span>
											{hero.year} <span className="hero__separator">/</span> Про
											фільм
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
									{params
										? "Знайдіть історію для себе."
										: "Що сьогодні дивимося?"}
								</SearchHeading>
								<p>Почніть із назви. Додайте рік, якщо пам’ятаєте.</p>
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
									<span>Спробуйте:</span>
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
										{params ? "ВАШ ПОШУК" : "ДЛЯ НАСТУПНОГО КІНОВЕЧОРА"}
									</span>
									<h2 id="catalog-heading">
										{params
											? `Результати для «${params.query}»`
											: "Варто побачити"}
									</h2>
								</div>
								{params ? (
									<div className="results-tools">
										{result && (
											<span>
												Знайдено: {number.format(result.totalResults)}
											</span>
										)}
										<button className="text-button" onClick={clearSearch}>
											<X size={15} />
											Скинути
										</button>
									</div>
								) : (
									<span className="section-heading__note">
										Різні історії. Одне хороше кіно.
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
											<h3>Щось пішло не так</h3>
											<p>{searchError}</p>
											<button
												className="button button--secondary"
												onClick={() => setReload((value) => value + 1)}
											>
												Спробувати ще раз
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
												<h3>Цей фільм ще ховається</h3>
												<p>
													Перевірте назву або спробуйте пошук без року.
													<br />
													Можна також використати оригінальну назву.
												</p>
												<button
													className="button button--secondary"
													onClick={clearSearch}
												>
													Почати новий пошук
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
									<h3>Не вдалося завантажити добірку</h3>
									<p>{featuredError}</p>
									<button
										className="button button--secondary"
										onClick={() => setReload((value) => value + 1)}
									>
										Спробувати ще раз
									</button>
								</div>
							) : featured.length ? (
								cards(featured)
							) : (
								<div className="empty-state">
									<Film size={34} />
									<h3>Почнімо з вашого вибору</h3>
									<p>Введіть назву фільму в пошуку вище.</p>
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
						onSearch={() => setTab("search")}
					/>
				</div>

				{tab === "saved" && (
					<section className="saved-page" aria-labelledby="saved-heading">
						<div className="section-heading">
							<div>
								<span className="eyebrow">ВАША КОЛЕКЦІЯ</span>
								<h1 id="saved-heading">Збережено на кіновечір</h1>
								<p>Ті самі фільми, до яких ви ще повернетеся.</p>
							</div>
							<span className="collection-count">{saved.length} у списку</span>
						</div>
						{!persistent && (
							<p className="storage-notice">
								Браузер не дозволяє зберегти список. Він буде доступний лише до
								перезавантаження сторінки.
							</p>
						)}
						{saved.length ? (
							cards(saved)
						) : (
							<div className="empty-state empty-state--saved">
								<span className="empty-state__icon">
									<Bookmark size={33} strokeWidth={1.4} />
								</span>
								<h2>Плани на вечір починаються тут</h2>
								<p>
									Натисніть закладку на картці фільму,
									<br />
									щоб залишити його для наступного перегляду.
								</p>
								<button
									className="button button--primary"
									onClick={() => setTab("search")}
								>
									<Search size={17} />
									Знайти фільм
								</button>
							</div>
						)}
					</section>
				)}
			</main>

			<footer className="site-footer container">
				<div>
					<span className="footer-brand">movieagent.</span>
					<span>Для тих, хто любить хороші історії.</span>
				</div>
				<div className="tmdb-credit">
					<p>
						Дані та постери:{" "}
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
