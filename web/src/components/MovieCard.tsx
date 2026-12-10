// Adapted from my-movies/src/Components/MovieCard/MovieCard.tsx.
import { memo, useState } from "react";
import { Bookmark, Film, Star } from "lucide-react";
import type { Movie } from "../../../src/movies/types.ts";

interface Props {
	movie: Movie;
	saved: boolean;
	onToggle: (movie: Movie) => void;
	onOpen: (movie: Movie) => void;
	compact?: boolean;
}

export const MovieCard = memo(function MovieCard({
	movie,
	saved,
	onToggle,
	onOpen,
	compact = false,
}: Props) {
	const [imageFailed, setImageFailed] = useState(false);
	return (
		<article className={`movie-card${compact ? " movie-card--compact" : ""}`}>
			<div className="movie-card__visual">
				<button
					className="movie-card__poster-button"
					onClick={() => onOpen(movie)}
					aria-label={`About ${movie.title}`}
				>
					{movie.posterUrl && !imageFailed ? (
						<img
							className="movie-card__poster"
							src={movie.posterUrl}
							alt={`${movie.title} poster`}
							loading="lazy"
							onError={() => setImageFailed(true)}
						/>
					) : (
						<span className="poster-fallback">
							<Film size={36} strokeWidth={1} />
							<span>No poster available</span>
						</span>
					)}
					{!compact && <span className="movie-card__more">About the film</span>}
				</button>
				{!compact && (
					<span className="rating">
						<Star size={13} fill="currentColor" />
						{movie.voteCount ? movie.rating.toFixed(1) : "—"}
					</span>
				)}
				{!compact && (
					<button
						className={`save-button${saved ? " is-saved" : ""}`}
						onClick={() => onToggle(movie)}
						aria-label={`${saved ? "Remove from saved" : "Save"}: ${movie.title}`}
						aria-pressed={saved}
					>
						<Bookmark size={18} fill={saved ? "currentColor" : "none"} />
					</button>
				)}
			</div>
			<div className="movie-card__info">
				<button className="movie-card__title" onClick={() => onOpen(movie)}>
					{movie.title}
				</button>
				<p className="movie-card__meta">
					{movie.year ?? "Year unknown"}
					{compact && movie.voteCount > 0 && (
						<>
							<span>·</span>
							<Star size={12} />
							{movie.rating.toFixed(1)}
						</>
					)}
				</p>
				{!compact && movie.title !== movie.originalTitle && (
					<p className="movie-card__original">{movie.originalTitle}</p>
				)}
			</div>
		</article>
	);
});
