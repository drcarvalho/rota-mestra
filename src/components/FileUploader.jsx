import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { ArrowRight, FileSpreadsheet, Upload } from 'lucide-react';

const ACCEPTED_EXTENSIONS = new Set(['csv', 'xlsx']);

const FileUploader = forwardRef(({ onUpload, onValidationError }, ref) => {
    const fileInputRef = useRef(null);
    const [isDragActive, setIsDragActive] = useState(false);

    const openPicker = () => {
        fileInputRef.current?.click();
    };

    useImperativeHandle(ref, () => ({ openPicker }), []);

    const validateAndUpload = (file) => {
        const ext = String(file?.name || '').split('.').pop().toLowerCase();
        if (ACCEPTED_EXTENSIONS.has(ext)) {
            onUpload(file);
        } else {
            onValidationError?.('Esse arquivo não serve: envie a planilha em CSV ou XLSX. PDF e foto não funcionam. Se for um .xls antigo, abra no Excel e salve como .xlsx.');
        }
    };

    const handleDragOver = (e) => {
        e.preventDefault();
        if (!isDragActive) setIsDragActive(true);
    };

    const handleDragLeave = (e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
            setIsDragActive(false);
        }
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragActive(false);
        const file = e.dataTransfer.files?.[0];
        if (file) validateAndUpload(file);
    };

    const handleChange = (e) => {
        const file = e.target.files?.[0];
        if (file) validateAndUpload(file);
        e.target.value = '';
    };

    return (
        <div
            onClick={openPicker}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openPicker();
                }
            }}
            role="button"
            tabIndex={0}
            aria-label="Enviar planilha de entregas em CSV ou XLSX"
            className={`upload-zone ${isDragActive ? 'upload-zone-active' : ''}`}
        >
            <div className="upload-icon-box" aria-hidden="true">
                {isDragActive ? <FileSpreadsheet size={22} /> : <Upload size={20} />}
            </div>

            <p className="upload-title">
                {isDragActive ? 'Solte a planilha aqui' : 'Enviar planilha de entregas'}
            </p>
            <p className="upload-subtitle">
                Toque para escolher a planilha do dia: Shopee, Mercado Livre, CSV ou Excel.
            </p>

            <span className="upload-cta">
                Escolher planilha <ArrowRight size={16} aria-hidden="true" />
            </span>

            <div className="upload-formats" aria-hidden="true">
                <span>XLSX</span>
                <span>CSV</span>
                <span>Shopee</span>
                <span>Mercado Livre</span>
            </div>

            <input
                type="file"
                ref={fileInputRef}
                className="sr-only"
                accept=".csv,.xlsx"
                onChange={handleChange}
            />
        </div>
    );
});

FileUploader.displayName = 'FileUploader';

export default FileUploader;
