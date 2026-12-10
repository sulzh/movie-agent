import { useEffect, useRef } from "react";
import { Bookmark, ExternalLink, Film, Star, X } from "lucide-react";
import type { Movie } from "../../../src/movies/types.ts";

export function MovieDialog({
	movie,
	saved,
	onToggle,
	onClose,
}: {
	movie: Movie;
	saved: boolean;
	onToggle: (movie: Movie) => void;
	onClose: () => void;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		ref.current?.showModal();
	}, []);
	return (
		<dialog
			className="movie-dialog"
			ref={ref}
			onClose={onClose}
			onClick={(event) => {
				if (event.target === event.currentTarget) ref.current?.close();
			}}
			aria-labelledby="movie-dialog-title"
		>
			<div className="movie-dialog__content">
				<button
					className="icon-button movie-dialog__close"
					aria-label="Close movie details"
					onClick={() => ref.current?.close()}
				>
					<X size={22} />
				</button>
				<div className="movie-dialog__poster">
					{movie.posterUrl ? (
						<img src={movie.posterUrl} alt={`${movie.title} poster`} />
					) : (
						<Film size={48} />
					)}
				</div>
				<div className="movie-dialog__info">
					<span className="eyebrow">ABOUT THE FILM</span>
					<h2 id="movie-dialog-title">{movie.title}</h2>
					{movie.title !== movie.originalTitle && (
						<p className="movie-dialog__original">{movie.originalTitle}</p>
					)}
					<div className="movie-dialog__metadata">
						<span>{movie.year ?? "Year unknown"}</span>
						<span className="movie-dialog__rating">
							<Star size={17} fill="currentColor" />
							{movie.voteCount
								? `${movie.rating.toFixed(1)} / 10`
								: "Not rated"}
						</span>
					</div>
					{movie.voteCount > 0 && (
						<p className="movie-dialog__votes">
							{new Intl.NumberFormat("en-US").format(movie.voteCount)} votes on
							TMDB
						</p>
					)}
					<p className="movie-dialog__overview">
						{movie.overview ||
							"No English synopsis is available yet. Find out more on TMDB."}
					</p>
					<div className="movie-dialog__actions">
						<button
							className="button button--primary"
							onClick={() => onToggle(movie)}
							aria-pressed={saved}
						>
							<Bookmark size={17} fill={saved ? "currentColor" : "none"} />
							{saved ? "Saved" : "Save for movie night"}
						</button>
						<a
							className="button button--secondary"
							href={movie.url}
							target="_blank"
							rel="noreferrer"
						>
							Open TMDB
							<ExternalLink size={15} />
						</a>
					</div>
				</div>
			</div>
		</dialog>
	);
}
