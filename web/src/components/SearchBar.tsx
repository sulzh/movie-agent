// Adapted from my-movies/src/Components/SearchBar/SearchBar.tsx.
import { Search, X } from "lucide-react";

export interface SearchDraft {
	query: string;
	year: string;
}
interface Props {
	value: SearchDraft;
	onChange: (value: SearchDraft) => void;
	onSubmit: () => void;
	busy: boolean;
}

export function SearchBar({ value, onChange, onSubmit, busy }: Props) {
	return (
		<form
			className="search-bar"
			role="search"
			onSubmit={(event) => {
				event.preventDefault();
				if (value.query.trim()) onSubmit();
			}}
		>
			<div className="search-bar__query">
				<Search size={22} aria-hidden="true" />
				<input
					aria-label="Назва фільму"
					type="search"
					autoComplete="off"
					placeholder="Який фільм шукаєте?"
					maxLength={200}
					required
					value={value.query}
					onChange={(event) =>
						onChange({ ...value, query: event.target.value })
					}
				/>
				{value.query && (
					<button
						type="button"
						className="clear-input"
						aria-label="Очистити назву"
						onClick={() => onChange({ ...value, query: "" })}
					>
						<X size={17} />
					</button>
				)}
			</div>
			<label className="search-bar__year">
				<span>Рік</span>
				<input
					aria-label="Рік випуску"
					type="number"
					placeholder="Будь-який"
					min={1800}
					max={9999}
					value={value.year}
					onChange={(event) => onChange({ ...value, year: event.target.value })}
				/>
			</label>
			<button
				className="button button--primary"
				type="submit"
				disabled={!value.query.trim() || busy}
			>
				{busy ? "Шукаємо…" : "Знайти фільм"}
			</button>
		</form>
	);
}
