import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, MapPin } from 'lucide-react';
import Button from '../ui/Button';
import {
    buildAllPointsGoogleMapsBlocks,
    buildRouteGpx,
    buildRouteKml
} from '../../utils/routeExport';
import { pluralize } from '../../utils/navigation';

const downloadTextFile = (content, fileName, type) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
};

// Todos os pontos no Google Maps: o Google aceita no máximo 10 paradas por
// link (9 no meio + a última), então rota grande abre em partes encadeadas.
// Para ver tudo de uma vez, o arquivo KML entra no Google My Maps.
const GoogleMapsAllPointsCard = ({
    items = [],
    stopStatuses = {},
    deliveryCountMode = 'packages',
    onFeedback
}) => {
    const [onlyPending, setOnlyPending] = useState(true);
    const [copied, setCopied] = useState(false);
    const [openedBlocks, setOpenedBlocks] = useState(() => new Set());

    const { blocks, totalStops, skipped, hasOversizedUrl } = useMemo(
        () => buildAllPointsGoogleMapsBlocks(items, { onlyPending, stopStatuses, deliveryCountMode }),
        [items, onlyPending, stopStatuses, deliveryCountMode]
    );

    const nextUnopenedIndex = useMemo(() => {
        const found = blocks.find((block) => !openedBlocks.has(`${onlyPending ? 'p' : 'a'}:${block.fromOrder}-${block.toOrder}`));
        return found ? found.index : blocks[0]?.index;
    }, [blocks, openedBlocks, onlyPending]);

    const openBlock = (block) => {
        const key = `${onlyPending ? 'p' : 'a'}:${block.fromOrder}-${block.toOrder}`;
        setOpenedBlocks((prev) => {
            const next = new Set(prev);
            next.add(key);
            return next;
        });
        window.open(block.url, '_blank', 'noopener,noreferrer');
    };

    if (!Array.isArray(items) || items.length < 2) return null;

    const copyLinks = async () => {
        const text = blocks
            .map((block) => `Paradas ${block.fromOrder} a ${block.toOrder}: ${block.url}`)
            .join('\n');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            onFeedback?.(
                blocks.length === 1
                    ? 'Link copiado.'
                    : `${blocks.length} links copiados, na ordem.`,
                'success'
            );
        } catch {
            onFeedback?.('Não copiou. Toque numa parte para abrir.', 'error');
        }
    };

    const downloadKml = () => {
        const { content, pointCount, skipped: noCoords } = buildRouteKml(items, { deliveryCountMode });
        if (pointCount === 0) {
            onFeedback?.('Nenhuma parada com ponto no mapa.', 'info');
            return;
        }
        downloadTextFile(content, 'rotaboa-rota.kml', 'application/vnd.google-earth.kml+xml;charset=utf-8');
        onFeedback?.(
            noCoords > 0
                ? `Baixado com ${pluralize(pointCount, 'ponto')}; ${pluralize(noCoords, 'parada')} sem ponto ficou fora.`
                : `Baixado com ${pluralize(pointCount, 'ponto')}.`,
            'success'
        );
    };

    const downloadGpx = () => {
        const { content, pointCount } = buildRouteGpx(items, { deliveryCountMode });
        if (pointCount === 0) {
            onFeedback?.('Nenhuma parada com ponto no mapa.', 'info');
            return;
        }
        downloadTextFile(content, 'rotaboa-rota.gpx', 'application/gpx+xml;charset=utf-8');
        onFeedback?.(`GPX baixado com ${pluralize(pointCount, 'ponto')}.`, 'success');
    };

    return (
        <div className="maps-blocks-wrap">
            <div className="maps-blocks-head">
                <span className="settings-group-label">
                    <MapPin size={14} aria-hidden="true" /> Todos os pontos no Google Maps
                </span>
                <button
                    type="button"
                    className="chip-btn"
                    onClick={() => { setOnlyPending((prev) => !prev); setCopied(false); setOpenedBlocks(new Set()); }}
                    aria-pressed={onlyPending}
                >
                    {onlyPending ? 'Mostrar todas' : 'Só as que faltam'}
                </button>
            </div>

            {blocks.length === 0 ? (
                <p className="clean-muted">
                    {onlyPending
                        ? 'Nada faltando. Toque em “Mostrar todas” para rever.'
                        : 'Nenhuma parada com endereço.'}
                </p>
            ) : (
                <>
                    <p className="clean-muted">
                        {blocks.length === 1
                            ? `${pluralize(totalStops, 'parada')} num link só.`
                            : `Máx. 10 paradas por link: abra uma parte, entregue, abra a próxima.`}
                        {skipped > 0 && ` ${pluralize(skipped, 'parada')} sem endereço fora.`}
                    </p>
                    {hasOversizedUrl && (
                        <p className="field-hint">
                            Endereço longo demais para o link. Se não abrir, baixe o KML abaixo.
                        </p>
                    )}
                    <div className="maps-blocks-grid">
                        {blocks.map((block) => {
                            const key = `${onlyPending ? 'p' : 'a'}:${block.fromOrder}-${block.toOrder}`;
                            const isOpened = openedBlocks.has(key);
                            const isSuggested = block.index === nextUnopenedIndex && !isOpened;
                            return (
                                <Button
                                    key={`all-points-${block.index}`}
                                    variant={isSuggested ? 'primary' : 'outline'}
                                    size="sm"
                                    className="maps-block-btn tabular-nums"
                                    onClick={() => openBlock(block)}
                                    aria-label={blocks.length === 1
                                        ? `Abrir ${pluralize(block.stopCount, 'parada')} no Google Maps${isOpened ? ' (aberta)' : ''}`
                                        : `Parte ${block.index}: paradas ${block.fromOrder} a ${block.toOrder} no Google Maps${isOpened ? ' (aberta)' : ''}`}
                                >
                                    {isOpened
                                        ? <Check size={12} aria-hidden="true" />
                                        : <ExternalLink size={12} aria-hidden="true" />}
                                    {blocks.length === 1
                                        ? `Abrir rota · ${pluralize(block.stopCount, 'parada')}`
                                        : `Parte ${block.index} · ${block.fromOrder}–${block.toOrder}`}
                                </Button>
                            );
                        })}
                    </div>
                    <div className="field-grid-2">
                        <Button variant="outline" size="sm" fullWidth onClick={copyLinks} aria-label="Copiar os links do Google Maps">
                            <Copy size={14} aria-hidden="true" /> {copied ? 'Links copiados' : 'Copiar links'}
                        </Button>
                        <Button variant="outline" size="sm" fullWidth onClick={downloadKml} aria-label="Baixar todos os pontos (KML)">
                            <Download size={14} aria-hidden="true" /> Baixar KML
                        </Button>
                    </div>
                    <p className="clean-muted">
                        Ver tudo de uma vez: baixe o KML e importe no
                        {' '}
                        <a
                            href="https://www.google.com/maps/d/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-link-btn"
                        >
                            Google My Maps
                        </a>
                        {' '}
                        (sem telefone de cliente).
                        {' '}
                        <button type="button" className="text-link-btn" onClick={downloadGpx}>
                            Baixar em GPX
                        </button>
                    </p>
                </>
            )}
        </div>
    );
};

export default GoogleMapsAllPointsCard;
