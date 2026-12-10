// Adapted from my-movies/src/Components/Paggination/Paggination.tsx.
import { ChevronLeft, ChevronRight } from "lucide-react";

export function Pagination({
	page,
	totalPages,
	onChange,
}: {
	page: number;
	totalPages: number;
	onChange: (page: number) => void;
}) {
	const last = Math.min(totalPages, 500);
	if (last <= 1) return null;
	const numbers = [...new Set([1, page - 1, page, page + 1, last])]
		.filter((value) => value > 0 && value <= last)
		.sort((a, b) => a - b);
	return (
		<nav className="pagination" aria-label="Search result pages">
			<button
				onClick={() => onChange(page - 1)}
				disabled={page <= 1}
				aria-label="Previous page"
			>
				<ChevronLeft size={18} />
			</button>
			{numbers.map((value, index) => (
				<span className="pagination__item" key={value}>
					{index > 0 && value - numbers[index - 1]! > 1 && (
						<span className="pagination__ellipsis">…</span>
					)}
					<button
						onClick={() => onChange(value)}
						className={page === value ? "is-current" : ""}
						aria-label={`Page ${value}`}
						aria-current={page === value ? "page" : undefined}
					>
						{value}
					</button>
				</span>
			))}
			<button
				onClick={() => onChange(page + 1)}
				disabled={page >= last}
				aria-label="Next page"
			>
				<ChevronRight size={18} />
			</button>
		</nav>
	);
}
