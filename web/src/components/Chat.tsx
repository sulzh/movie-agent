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
	"Find Dune from 2021",
	"I'm looking for Perfect Days",
	"Find movies called Batman",
];

export function Chat({ savedIds, onToggle, onOpen, onSearch }: Props) {
	const [messages, setMessages] = useState<ChatMessage[]>([]);
	const [draft, setDraft] = useState("");
	const [busy, setBusy] = useState(false);
	const [status, setStatus] = useState("Thinking…");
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
		setStatus("Thinking…");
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
				? "Response stopped."
				: error instanceof Error
					? error.message
					: "Could not get a response.";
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
					<span className="eyebrow">LET'S FIND YOUR NEXT FILM</span>
					<h1 id="chat-heading">Let's talk movies.</h1>
					<p>Name a film, narrow down the year, and let your assistant help.</p>
				</div>
				<button className="button button--secondary" onClick={reset}>
					<Plus size={17} />
					New chat
				</button>
			</div>
			<div className="chat-panel">
				<div className="chat-panel__top">
					<span className="agent-avatar">
						<Sparkles size={20} />
					</span>
					<div>
						<strong>Movie assistant</strong>
						<span>Finds films. Remembers the conversation.</span>
					</div>
				</div>
				<div
					className="chat-messages"
					role="log"
					aria-label="Conversation with your movie assistant"
					aria-live="polite"
					aria-relevant="additions"
				>
					{!messages.length && (
						<div className="chat-welcome">
							<span className="chat-welcome__icon">
								<Clapperboard size={34} strokeWidth={1.4} />
							</span>
							<h2>What's on tonight?</h2>
							<p>
								I can help you find the right film.
								<br />
								Let's start with a title you remember.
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
										<button onClick={onSearch}>Search by title</button>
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
						Message your movie assistant
					</label>
					<textarea
						id="chat-input"
						value={draft}
						onChange={(event) => setDraft(event.target.value)}
						placeholder="Try: find Inception from 2010…"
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
							aria-label="Stop response"
							onClick={() => controller.current?.abort()}
						>
							<CircleStop size={20} />
						</button>
					) : (
						<button
							className="chat-composer__send"
							type="submit"
							disabled={!draft.trim()}
							aria-label="Send message"
						>
							<Send size={19} />
						</button>
					)}
				</form>
				<p className="chat-disclaimer">
					Your assistant can make mistakes. Check movie details on TMDB.
				</p>
			</div>
		</section>
	);
}
