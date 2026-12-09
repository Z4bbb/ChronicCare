import { useCallback } from "react"
import { useLocation, useNavigate, useSearchParams } from "react-router-dom"
import { parseOpenId, withOpenId } from "@/lib/openParam"

const FROM_LIST = "openedFromList"

/**
 * The record open in a detail sheet, kept in the URL as ?open=<id>.
 * - Opening from a list pushes a history entry marked as opened-from-list, so browser Back closes the
 *   sheet; closing it goes back one entry (the list, with its filters and page exactly as they were).
 * - A record opened any other way (a notification link, a pasted URL) is closed by removing only the
 *   `open` parameter in place, so Back still leaves the page normally.
 * - Other query parameters are never touched.
 */
export function useOpenRecord(): [string | null, (id: string | null) => void] {
  const [searchParams, setSearchParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const openedFromList = (location.state as Record<string, unknown> | null)?.[FROM_LIST] === true
  const selectedId = parseOpenId(searchParams.get("open"))

  const select = useCallback(
    (id: string | null) => {
      if (id !== null) {
        setSearchParams((prev) => withOpenId(prev, id), { state: { [FROM_LIST]: true } })
      } else if (openedFromList) {
        navigate(-1)
      } else {
        setSearchParams((prev) => withOpenId(prev, null), { replace: true })
      }
    },
    [openedFromList, navigate, setSearchParams]
  )

  return [selectedId, select]
}
