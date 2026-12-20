import { GeoPlacesClient, ReverseGeocodeCommand } from '@aws-sdk/client-geo-places';

const client = new GeoPlacesClient({});

// Returns a one-line address, or '' on any failure so the customer can type it instead.
export async function reverseGeocode(latitude, longitude) {
    try {
        const { ResultItems = [] } = await client.send(new ReverseGeocodeCommand({
            QueryPosition: [longitude, latitude], MaxResults: 1, Language: 'en',
        }), { abortSignal: AbortSignal.timeout(4000) });
        return ResultItems[0]?.Address?.Label?.slice(0, 200) || '';
    } catch {
        // Never log the error: it could carry the customer's coordinates.
        return '';
    }
}
