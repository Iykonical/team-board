import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "./api.ts";
import type { BoardDetail, Card, List, Member } from "./types.ts";

export const boardKey = (boardId: string) => ["board", boardId];
export const listsKey = (boardId: string) => ["lists", boardId];

export function useBoard(boardId: string) {
  return useQuery({
    queryKey: boardKey(boardId),
    queryFn: async () => (await api<{ board: BoardDetail }>(`/boards/${boardId}`)).board,
  });
}

export function useLists(boardId: string) {
  return useQuery({
    queryKey: listsKey(boardId),
    queryFn: async () => (await api<{ lists: List[] }>(`/boards/${boardId}/lists`)).lists,
  });
}

// Every change to lists and cards. Each one updates the cached board first
// (optimistic), so the UI responds instantly, then re-fetches from the server
// when the request finishes to correct anything that went wrong.
export function useBoardActions(boardId: string, onError: (message: string) => void) {
  const qc = useQueryClient();
  const key = listsKey(boardId);

  const setLists = (update: (lists: List[]) => List[]) =>
    qc.setQueryData<List[]>(key, (old) => (old ? update(old) : old));
  const resync = () => qc.invalidateQueries({ queryKey: key });
  const handlers = {
    onError: (err: unknown) => onError(errorMessage(err)),
    onSettled: resync,
  };
  const mapCards = (lists: List[], fn: (cards: Card[]) => Card[]) =>
    lists.map((l) => ({ ...l, cards: fn(l.cards) }));

  const addList = useMutation({
    mutationFn: (title: string) =>
      api<{ list: List }>(`/boards/${boardId}/lists`, { method: "POST", body: { title } }),
    onSuccess: ({ list }) => setLists((lists) => [...lists, list]),
    ...handlers,
  });

  const renameList = useMutation({
    mutationFn: ({ listId, title }: { listId: string; title: string }) => {
      setLists((lists) => lists.map((l) => (l.id === listId ? { ...l, title } : l)));
      return api(`/lists/${listId}`, { method: "PATCH", body: { title } });
    },
    ...handlers,
  });

  const deleteList = useMutation({
    mutationFn: (listId: string) => {
      setLists((lists) => lists.filter((l) => l.id !== listId));
      return api(`/lists/${listId}`, { method: "DELETE" });
    },
    ...handlers,
  });

  // `next` is the board as it should look after the drop, computed by the drag code.
  const moveList = useMutation({
    mutationFn: ({ listId, index, next }: { listId: string; index: number; next: List[] }) => {
      qc.setQueryData(key, next);
      return api(`/lists/${listId}`, { method: "PATCH", body: { index } });
    },
    ...handlers,
  });

  const addCard = useMutation({
    mutationFn: ({ listId, title }: { listId: string; title: string }) =>
      api<{ card: Card }>(`/lists/${listId}/cards`, { method: "POST", body: { title } }),
    onSuccess: ({ card }) =>
      setLists((lists) => lists.map((l) => (l.id === card.listId ? { ...l, cards: [...l.cards, card] } : l))),
    ...handlers,
  });

  const updateCard = useMutation({
    mutationFn: ({ cardId, ...changes }: { cardId: string; title?: string; description?: string }) => {
      setLists((lists) => mapCards(lists, (cards) => cards.map((c) => (c.id === cardId ? { ...c, ...changes } : c))));
      return api(`/cards/${cardId}`, { method: "PATCH", body: changes });
    },
    ...handlers,
  });

  const deleteCard = useMutation({
    mutationFn: (cardId: string) => {
      setLists((lists) => mapCards(lists, (cards) => cards.filter((c) => c.id !== cardId)));
      return api(`/cards/${cardId}`, { method: "DELETE" });
    },
    ...handlers,
  });

  const moveCard = useMutation({
    mutationFn: ({ cardId, listId, index, next }: { cardId: string; listId: string; index: number; next: List[] }) => {
      qc.setQueryData(key, next);
      return api(`/cards/${cardId}/move`, { method: "POST", body: { listId, index } });
    },
    ...handlers,
  });

  return { addList, renameList, deleteList, moveList, addCard, updateCard, deleteCard, moveCard };
}

export type BoardActions = ReturnType<typeof useBoardActions>;

export function useMemberActions(boardId: string) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: boardKey(boardId) });
    qc.invalidateQueries({ queryKey: ["boards"] });
  };

  const add = useMutation({
    mutationFn: (email: string) =>
      api<{ member: Member }>(`/boards/${boardId}/members`, { method: "POST", body: { email } }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (userId: string) => api(`/boards/${boardId}/members/${userId}`, { method: "DELETE" }),
    onSuccess: refresh,
  });
  const rename = useMutation({
    mutationFn: (name: string) => api(`/boards/${boardId}`, { method: "PATCH", body: { name } }),
    onSuccess: refresh,
  });
  const deleteBoard = useMutation({
    mutationFn: () => api(`/boards/${boardId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["boards"] }),
  });

  return { add, remove, rename, deleteBoard };
}
