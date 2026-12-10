import { useEffect, useRef, useState } from "react";
import {
	CircleStop,
	Clapperboard,
	Plus,
	Search,
	Send,
	Sparkles,
} from "lucide-react";
import Markdown from "react-markdown";
import type { Movie } from "../../../src/movies/types.ts";
import { streamChat } from "../api.ts";
import { MovieCard } from "./MovieCard.tsx";

interface ChatMessage {
	id: string;
	role: "user" | "assistant";
	text: string;
	movies?: Movie[];
	error?: string;
}
interface Props {
	savedIds: Set<number>;
	onToggle: (movie: Movie) => void;
	onOpen: (movie: Movie) => void;
	onSearch: () => void;
}
const prompts = [
	"Знайди Dune 2021 року",
	"Шукаю фільм Perfect Days",
	"Покажи фільми з назвою Batman",
];

export function Chat({ savedIds, onToggle, onOpen, onSearch }: Props) {
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [draft, setDraft] = useState("");
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState("Думаю…");
	const sessionId = useRef<string | undefined>(undefined);
	const controller = useRef<AbortController | null>(null);
	const generation = useRef(0);
	const end = useRef<HTMLDivElement>(null);
	useEffect(
		() => () => {
			controller.current?.abort();
		},
		[],
	);
	useEffect(() => {
		end.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
	}, [messages.length, messages.at(-1)?.text]);

	async function send(text: string) {
		if (busy || !text.trim()) return;
		const turn = ++generation.current;
		const id = crypto.randomUUID();
		setMessages((previous) => [
			...previous,
			{ id: crypto.randomUUID(), role: "user", text: text.trim() },
			{ id, role: "assistant", text: "" },
		]);
		setDraft("");
		setBusy(true);
		setStatus("Думаю…");
		const abort = new AbortController();
		controller.current = abort;
		try {
			for await (const event of streamChat(
				text.trim(),
				sessionId.current,
				abort.signal,
			)) {
				if (turn !== generation.current) return;
				if (event.type === "session") sessionId.current = event.sessionId;
				if (event.type === "status") setStatus(event.message);
				if (event.type === "token")
					setMessages((previous) =>
						previous.map((message) =>
							message.id === id
								? { ...message, text: message.text + event.token }
								: message,
						),
					);
				if (event.type === "movies")
					setMessages((previous) =>
						previous.map((message) =>
							message.id === id
								? {
										...message,
										movies: [
											...new Map(
												[...(message.movies ?? []), ...event.movies].map(
													(movie) => [movie.id, movie],
												),
											).values(),
										],
									}
								: message,
						),
					);
			}
		} catch (error) {
			if (turn !== generation.current) return;
			const message = abort.signal.aborted
				? "Відповідь зупинено."
				: error instanceof Error
					? error.message
					: "Не вдалося отримати відповідь.";
			setMessages((previous) =>
				previous.map((item) =>
					item.id === id ? { ...item, error: message } : item,
				),
			);
		} finally {
			if (turn === generation.current) {
				setBusy(false);
				controller.current = null;
			}
		}
	}

	function reset() {
		generation.current++;
		controller.current?.abort();
		controller.current = null;
		sessionId.current = undefined;
		setMessages([]);
		setBusy(false);
		setDraft("");
	}

	return (
		<section className="chat-page" aria-labelledby="chat-heading">
			<div className="chat-page__heading">
				<div>
					<span className="eyebrow">ЗНАЙДЕМО РАЗОМ</span>
					<h1 id="chat-heading">Поговорімо про кіно.</h1>
					<p>Назвіть фільм, уточніть рік — решту залиште помічнику.</p>
				</div>
				<button className="button button--secondary" onClick={reset}>
					<Plus size={17} />
					Новий діалог
				</button>
			</div>
			<div className="chat-panel">
				<div className="chat-panel__top">
					<span className="agent-avatar">
						<Sparkles size={20} />
					</span>
					<div>
						<strong>Кінопомічник</strong>
						<span>Знаходить фільми. Пам’ятає розмову.</span>
					</div>
				</div>
				<div
					className="chat-messages"
					role="log"
					aria-label="Діалог із кінопомічником"
					aria-live="polite"
					aria-relevant="additions"
				>
					{!messages.length && (
						<div className="chat-welcome">
							<span className="chat-welcome__icon">
								<Clapperboard size={34} strokeWidth={1.4} />
							</span>
							<h2>Що сьогодні дивимося?</h2>
							<p>
								Допоможу знайти саме той фільм.
								<br />
								Почнімо з назви, яку ви пам’ятаєте.
							</p>
							<div className="chat-prompts">
								{prompts.map((prompt) => (
									<button key={prompt} onClick={() => void send(prompt)}>
										<Search size={15} />
										{prompt}
									</button>
								))}
							</div>
						</div>
					)}
					{messages.map((message, index) => (
						<div
							className={`chat-message chat-message--${message.role}`}
							key={message.id}
						>
							{message.role === "assistant" && (
								<span className="agent-avatar agent-avatar--small">
									<Sparkles size={15} />
								</span>
							)}
							<div className="chat-message__body">
								{message.text &&
									(message.role === "assistant" ? (
										<div className="markdown">
											<Markdown
												components={{
													a: ({ children, ...props }) => (
														<a {...props} target="_blank" rel="noreferrer">
															{children}
														</a>
													),
												}}
											>
												{message.text}
											</Markdown>
										</div>
									) : (
										<p>{message.text}</p>
									))}
								{message.movies && message.movies.length > 0 && (
									<div className="chat-movies">
										{message.movies.map((movie) => (
											<MovieCard
												key={movie.id}
												movie={movie}
												saved={savedIds.has(movie.id)}
												onToggle={onToggle}
												onOpen={onOpen}
												compact
											/>
										))}
									</div>
								)}
								{busy && index === messages.length - 1 && !message.text && (
									<span className="chat-thinking">
										<span className="thinking-dots">
											<i />
											<i />
											<i />
										</span>
										{status}
									</span>
								)}
								{message.error && (
									<div className="chat-error" role="alert">
										<p>{message.error}</p>
										<button onClick={onSearch}>Перейти до пошуку</button>
									</div>
								)}
							</div>
						</div>
					))}
					<div ref={end} />
				</div>
				<form
					className="chat-composer"
					onSubmit={(event) => {
						event.preventDefault();
						void send(draft);
					}}
				>
					<label className="sr-only" htmlFor="chat-input">
						Повідомлення кінопомічнику
					</label>
					<textarea
						id="chat-input"
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
						placeholder="Наприклад: знайди Inception 2010 року…"
						maxLength={2000}
						rows={1}
						disabled={busy}
						onKeyDown={(event) => {
							if (
								event.key === "Enter" &&
								!event.shiftKey &&
								!event.nativeEvent.isComposing
							) {
								event.preventDefault();
								void send(draft);
							}
						}}
					/>
					{busy ? (
						<button
							className="chat-composer__send"
							type="button"
							aria-label="Зупинити відповідь"
							onClick={() => controller.current?.abort()}
						>
							<CircleStop size={20} />
						</button>
					) : (
						<button
							className="chat-composer__send"
							type="submit"
							disabled={!draft.trim()}
							aria-label="Надіслати повідомлення"
						>
							<Send size={19} />
						</button>
					)}
				</form>
				<p className="chat-disclaimer">
					Помічник може помилятися. Перевіряйте інформацію про фільм у TMDB.
				</p>
			</div>
		</section>
	);
}
